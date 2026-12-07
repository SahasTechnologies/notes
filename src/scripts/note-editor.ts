import {
  Code,
  createElement,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Minus,
  TextQuote,
  Type,
  type IconNode,
} from 'lucide';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

const article = document.querySelector<HTMLElement>('[data-note][data-editable="true"]');

if (article) {
  const titleEl = article.querySelector<HTMLElement>('[data-title]');
  const descEl = article.querySelector<HTMLElement>('[data-description]');
  const bodyEl = article.querySelector<HTMLElement>('[data-body]');
  const tagsEl = article.querySelector<HTMLInputElement>('[data-tags]');
  const subjectEl = article.querySelector<HTMLSelectElement>('[data-subject]');
  const subjectDot = article.querySelector<HTMLElement>('[data-subject-dot]');
  const statusEl = article.querySelector<HTMLElement>('[data-status]');
  const updatedEl = article.querySelector<HTMLElement>('[data-updated]');
  const readingEl = article.querySelector<HTMLElement>('[data-reading]');
  const breadcrumbTitle = article.querySelector<HTMLElement>('[data-breadcrumb-title]');
  const slug = article.dataset.slug ?? '';

  if (titleEl && bodyEl && statusEl && slug) {
    const turndown = new TurndownService({
      headingStyle: 'atx',
      hr: '---',
      bulletListMarker: '-',
      codeBlockStyle: 'fenced',
      emDelimiter: '_',
      strongDelimiter: '**',
    });
    turndown.use(gfm);
    turndown.remove(['script', 'style']);

    // Turndown reads <pre> as textContent, which drops every line break: the
    // Enter key writes <br>/<div>, and the server-rendered blocks use Shiki's
    // per-line spans. Both would collapse to one line on save.
    const codeBlockText = (pre: HTMLElement) => {
      const code = pre.querySelector('code') ?? pre;
      const clone = code.cloneNode(true) as HTMLElement;

      const lines = Array.from(clone.querySelectorAll('.line'));
      if (lines.length > 1) {
        return lines.map((line) => (line.textContent ?? '').replace(/\u00a0/g, ' ')).join('\n');
      }

      for (const br of Array.from(clone.querySelectorAll('br'))) br.replaceWith('\n');
      for (const block of Array.from(clone.querySelectorAll('div, p')).reverse()) {
        block.replaceWith(`\n${block.textContent ?? ''}\n`);
      }

      return (clone.textContent ?? '').replace(/\u00a0/g, ' ');
    };

    turndown.addRule('codeBlockLines', {
      filter: ['pre'],
      replacement: (_content, node) => {
        const pre = node as HTMLElement;
        const text = codeBlockText(pre).replace(/\n+$/, '');
        // An empty block is a placeholder while editing, not content.
        if (!text.trim()) return '';
        const language = (pre.getAttribute('data-language') || '').replace(/^plaintext$/i, '');
        return `\n\n\`\`\`${language}\n${text}\n\`\`\`\n\n`;
      },
    });
    turndown.addRule('boldTag', { filter: ['b'], replacement: (content) => `**${content}**` });
    turndown.addRule('italicTag', { filter: ['i'], replacement: (content) => `_${content}_` });

    let dirty = false;
    let saving = false;
    let pending = false;
    let timer: number | undefined;
    let clearStatus: number | undefined;

    const setStatus = (text: string, tone: '' | 'saving' | 'saved' | 'error' = '') => {
      statusEl.textContent = text;
      statusEl.className = tone ? `save-state is-${tone}` : 'save-state';

      window.clearTimeout(clearStatus);
      if (tone === 'saved') {
        clearStatus = window.setTimeout(() => {
          statusEl.textContent = '';
          statusEl.className = 'save-state';
        }, 2200);
      }
    };

    const readingTime = (words: number) => `${Math.max(1, Math.round(words / 220))} min read`;

    const save = async () => {
      if (!dirty) return;
      // A slash command is transient editing UI, not page content: wait until
      // it is applied or dismissed before writing the file.
      if (slashOpen || slashPending) return;
      if (saving) {
        pending = true;
        return;
      }

      saving = true;
      dirty = false;
      setStatus('Saving…', 'saving');

      const body = turndown.turndown(bodyEl.innerHTML).trim();

      const payload = {
        title: (titleEl.textContent ?? '').trim() || 'Untitled',
        slug,
        originalSlug: slug,
        overwrite: true,
        description: (descEl?.textContent ?? '').trim(),
        tags: (tagsEl?.value ?? '')
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        subject: subjectEl?.value ?? '',
        body,
      };

      try {
        const response = await fetch('/api/wiki/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const result = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          updated?: string;
        };

        if (!response.ok || !result.ok) throw new Error(result.error || 'Could not save.');

        const words = body.split(/\s+/).filter(Boolean).length;
        if (readingEl) readingEl.textContent = readingTime(words);
        if (breadcrumbTitle) breadcrumbTitle.textContent = payload.title;
        if (updatedEl && result.updated) {
          const date = new Date(`${result.updated}T00:00:00Z`);
          updatedEl.textContent = `Updated ${date.toLocaleDateString('en-AU', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC',
          })}`;
        }

        setStatus('Saved', 'saved');
      } catch (error) {
        dirty = true;
        setStatus(error instanceof Error ? `Not saved — ${error.message}` : 'Not saved', 'error');
      } finally {
        saving = false;
        if (pending) {
          pending = false;
          void save();
        }
      }
    };

    const schedule = () => {
      dirty = true;
      window.clearTimeout(timer);
      if (!slashOpen && !slashPending) timer = window.setTimeout(() => void save(), 800);
    };

    const flush = () => {
      window.clearTimeout(timer);
      void save();
    };

    /* -- caret and block helpers ------------------------------------------ */

    const caretRange = (): Range | null => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;

      const range = selection.getRangeAt(0);
      if (!bodyEl.contains(range.startContainer)) return null;
      return range.cloneRange();
    };

    const blockOf = (node: Node | null): HTMLElement | null => {
      let element = node instanceof HTMLElement ? node : (node?.parentElement ?? null);

      while (element && element !== bodyEl) {
        if (/^(P|H1|H2|H3|H4|H5|H6|LI|BLOCKQUOTE|PRE|DIV)$/.test(element.tagName)) return element;
        element = element.parentElement;
      }

      return null;
    };

    const topLevel = (element: HTMLElement | null): HTMLElement | null => {
      let current = element;
      while (current?.parentElement && current.parentElement !== bodyEl) current = current.parentElement;
      return current && current !== bodyEl ? current : null;
    };

    const placeCaret = (element: HTMLElement, atStart = false) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(atStart);

      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      element.scrollIntoView({ block: 'nearest' });
    };

    const emptyParagraph = () => {
      const paragraph = document.createElement('p');
      paragraph.appendChild(document.createElement('br'));
      return paragraph;
    };

    /* -- the slash menu --------------------------------------------------- */

    type BlockId = 'text' | 'h1' | 'h2' | 'h3' | 'ul' | 'ol' | 'quote' | 'code' | 'divider';

    const ALIASES: Record<BlockId, string> = {
      text: 'paragraph',
      h1: 'h1 title',
      h2: 'h2 subtitle',
      h3: 'h3 subtitle',
      ul: 'ul bullet list',
      ol: 'ol numbered list',
      quote: 'blockquote citation',
      code: 'snippet pre mono',
      divider: 'hr rule separator',
    };

    const BLOCKS: { id: BlockId; title: string; hint: string; icon: IconNode }[] = [
      { id: 'text', title: 'Text', hint: 'Just start writing with plain text.', icon: Type },
      { id: 'h1', title: 'Heading 1', hint: 'Big section heading.', icon: Heading1 },
      { id: 'h2', title: 'Heading 2', hint: 'Medium section heading.', icon: Heading2 },
      { id: 'h3', title: 'Heading 3', hint: 'Small section heading.', icon: Heading3 },
      { id: 'ul', title: 'Bulleted list', hint: 'Create a simple bulleted list.', icon: List },
      { id: 'ol', title: 'Numbered list', hint: 'Create a list with numbering.', icon: ListOrdered },
      { id: 'quote', title: 'Quote', hint: 'Capture a quote.', icon: TextQuote },
      { id: 'code', title: 'Code', hint: 'Capture a code snippet.', icon: Code },
      { id: 'divider', title: 'Divider', hint: 'Visually divide blocks.', icon: Minus },
    ];

    const menu = document.createElement('div');
    menu.className = 'slash-menu';
    menu.id = 'slash-menu';
    menu.hidden = true;
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', 'Blocks');

    bodyEl.setAttribute('aria-controls', menu.id);
    bodyEl.setAttribute('aria-expanded', 'false');
    bodyEl.setAttribute('aria-haspopup', 'listbox');

    const menuLabel = document.createElement('p');
    menuLabel.className = 'slash-group';
    menuLabel.textContent = 'Basic blocks';

    const menuList = document.createElement('div');
    menuList.className = 'slash-items';

    const menuEmpty = document.createElement('p');
    menuEmpty.className = 'slash-empty';
    menuEmpty.textContent = 'No blocks match';
    menuEmpty.hidden = true;

    for (const block of BLOCKS) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'slash-item';
      item.dataset.block = block.id;
      item.id = `slash-block-${block.id}`;
      item.dataset.keywords = `${block.title} ${ALIASES[block.id]}`.toLowerCase();
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', 'false');

      const iconWrap = document.createElement('span');
      iconWrap.className = 'slash-icon';
      const icon = createElement(block.icon);
      icon.setAttribute('width', '16');
      icon.setAttribute('height', '16');
      icon.setAttribute('stroke-width', '1.8');
      iconWrap.appendChild(icon);

      const textWrap = document.createElement('span');
      textWrap.className = 'slash-text';

      const title = document.createElement('span');
      title.className = 'slash-title';
      title.textContent = block.title;

      const hint = document.createElement('span');
      hint.className = 'slash-hint';
      hint.textContent = block.hint;

      textWrap.append(title, hint);
      item.append(iconWrap, textWrap);
      menuList.appendChild(item);
    }

    menu.append(menuLabel, menuList, menuEmpty);
    document.body.appendChild(menu);

    let slashOpen = false;
    let slashPending = false;
    let slashAnchor: { node: Node; offset: number } | null = null;
    let slashIndex = 0;

    const items = () => Array.from(menuList.querySelectorAll<HTMLButtonElement>('.slash-item'));
    const visibleItems = () => items().filter((item) => !item.hidden);

    const paintActive = () => {
      const visible = visibleItems();
      if (visible.length === 0) {
        menuEmpty.hidden = false;
        menu.removeAttribute('aria-activedescendant');
        return;
      }

      menuEmpty.hidden = true;
      slashIndex = Math.max(0, Math.min(slashIndex, visible.length - 1));

      items().forEach((item) => {
        const active = visible[slashIndex] === item;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-selected', String(active));
      });

      const active = visible[slashIndex];
      if (active) menu.setAttribute('aria-activedescendant', active.id);
      if (active) {
        const menuRect = menu.getBoundingClientRect();
        const itemRect = active.getBoundingClientRect();
        if (itemRect.top < menuRect.top || itemRect.bottom > menuRect.bottom) {
          active.scrollIntoView({ block: 'nearest' });
        }
      }
    };

    const filterItems = (query: string) => {
      const needle = query.trim().toLowerCase();
      let shown = 0;

      for (const item of items()) {
        const match = !needle || (item.dataset.keywords ?? '').includes(needle);
        item.hidden = !match;
        if (match) shown += 1;
      }

      slashIndex = 0;
      paintActive();
      menuEmpty.hidden = shown > 0;
    };

    const caretRect = (): DOMRect | null => {
      const caret = caretRange();
      if (!caret) return null;

      let rect = caret.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        const block = blockOf(caret.startContainer);
        if (block) rect = block.getBoundingClientRect();
      }

      return rect.width === 0 && rect.height === 0 ? null : rect;
    };

    const positionMenu = () => {
      let rect = caretRect();
      if (!rect) return;

      // A caret below the fold (or above it) would otherwise anchor the menu
      // off-screen, so bring the line into view first and measure again.
      if (rect.top < 8 || rect.bottom > window.innerHeight - 8) {
        blockOf(window.getSelection()?.anchorNode ?? null)?.scrollIntoView({ block: 'nearest' });
        rect = caretRect() ?? rect;
      }

      const width = menu.offsetWidth || 288;
      const height = menu.offsetHeight || 320;
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
      let top = rect.bottom + 8;

      if (top + height > window.innerHeight - 12) top = rect.top - height - 8;
      top = Math.max(12, Math.min(top, window.innerHeight - height - 12));

      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
    };

    const closeSlash = () => {
      const wasOpen = slashOpen || slashPending;
      slashOpen = false;
      slashPending = false;
      slashAnchor = null;
      menu.hidden = true;
      menu.removeAttribute('aria-activedescendant');
      bodyEl.setAttribute('aria-expanded', 'false');
      if (wasOpen && dirty) schedule();
    };

    const commandText = (anchor: { node: Node; offset: number }, caret: Range): string | null => {
      if (!anchor.node.isConnected) return null;
      if (blockOf(anchor.node) !== blockOf(caret.startContainer)) return null;

      try {
        const range = document.createRange();
        range.setStart(anchor.node, anchor.offset);
        range.setEnd(caret.startContainer, caret.startOffset);

        if (!bodyEl.contains(range.commonAncestorContainer)) return null;

        const text = range.toString();
        if (!text.startsWith('/') || text.includes('\n')) return null;
        return text.slice(1);
      } catch {
        return null;
      }
    };

    const discardCommand = () => {
      const caret = caretRange();
      const anchor = slashAnchor;

      if (caret && anchor?.node.isConnected) {
        try {
          const range = document.createRange();
          range.setStart(anchor.node, anchor.offset);
          range.setEnd(caret.startContainer, caret.startOffset);
          range.deleteContents();

          const after = range.cloneRange();
          after.collapse(true);
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(after);
        } catch {
          // The caret moved out from under the command; just close.
        }
      }

      closeSlash();
    };

    const updateSlash = () => {
      const caret = caretRange();
      if (!caret || !slashAnchor) {
        closeSlash();
        return;
      }

      const query = commandText(slashAnchor, caret);
      if (query == null) {
        closeSlash();
        return;
      }

      if (!slashOpen) {
        slashOpen = true;
        menu.hidden = false;
        bodyEl.setAttribute('aria-expanded', 'true');
      }

      filterItems(query);
      positionMenu();
    };

    const insertBlock = (id: BlockId) => {
      const caret = caretRange();
      const anchor = slashAnchor;
      if (!caret || !anchor) {
        closeSlash();
        return;
      }

      const current = blockOf(caret.startContainer);
      const textBefore = (current?.textContent ?? '').trim();

      const remove = document.createRange();
      remove.setStart(anchor.node, anchor.offset);
      remove.setEnd(caret.startContainer, caret.startOffset);
      const command = remove.toString();
      remove.deleteContents();

      let onlyCommand = textBefore === command.trim();
      let target: HTMLElement | null = onlyCommand ? current : topLevel(current);

      if (onlyCommand && current) current.textContent = '';

      if (current?.tagName === 'LI') {
        // A slash command inside a list item continues that list.
        if (id === 'ul' || id === 'ol') {
          closeSlash();
          placeCaret(current);
          schedule();
          return;
        }

        // Headings, quotes, code and dividers are not valid inside a <ul>, so
        // lift the block out: replace a list that only held this item, or put
        // the block after a list that still has content.
        const list = current.parentElement;
        if (list && (list.tagName === 'UL' || list.tagName === 'OL')) {
          if (!(current.textContent ?? '').trim()) current.remove();

          if (list.children.length === 0) {
            target = list;
            onlyCommand = true;
          } else {
            target = topLevel(list) ?? list;
            onlyCommand = false;
          }
        }
      }

      const nodes: HTMLElement[] = [];
      let caretTarget: HTMLElement | null = null;
      let caretAtStart = false;

      switch (id) {
        case 'text':
          caretTarget = document.createElement('p');
          nodes.push(caretTarget);
          break;
        case 'h1':
        case 'h2':
        case 'h3': {
          const heading = document.createElement(id);
          caretTarget = heading;
          nodes.push(heading);
          break;
        }
        case 'ul':
        case 'ol': {
          const list = document.createElement(id);
          const item = document.createElement('li');
          list.appendChild(item);
          caretTarget = item;
          nodes.push(list);
          break;
        }
        case 'quote': {
          const quote = document.createElement('blockquote');
          const paragraph = document.createElement('p');
          quote.appendChild(paragraph);
          caretTarget = paragraph;
          nodes.push(quote);
          break;
        }
        case 'code': {
          const pre = document.createElement('pre');
          const code = document.createElement('code');
          code.appendChild(document.createElement('br'));
          pre.appendChild(code);
          caretTarget = code;
          caretAtStart = true;
          nodes.push(pre);
          break;
        }
        case 'divider': {
          const hr = document.createElement('hr');
          const paragraph = emptyParagraph();
          nodes.push(hr, paragraph);
          caretTarget = paragraph;
          break;
        }
      }

      if (target) {
        if (onlyCommand) target.replaceWith(...nodes);
        else target.after(...nodes);
      } else {
        bodyEl.append(...nodes);
      }

      if (caretTarget) placeCaret(caretTarget, caretAtStart);
      closeSlash();
      schedule();
    };

    const chooseActive = () => {
      const visible = visibleItems();
      const item = visible[slashIndex];
      const id = item?.dataset.block as BlockId | undefined;
      if (id) insertBlock(id);
    };

    menu.addEventListener('mousedown', (event) => {
      // Let a drag on the panel's own scrollbar through.
      if (event.target !== menu) event.preventDefault();
    });

    menu.addEventListener('click', (event) => {
      const item = (event.target as HTMLElement).closest<HTMLElement>('[data-block]');
      const id = item?.dataset.block as BlockId | undefined;
      if (id) insertBlock(id);
    });

    menu.addEventListener('mousemove', (event) => {
      const item = (event.target as HTMLElement).closest<HTMLElement>('.slash-item');
      if (!item || item.hidden) return;

      const index = visibleItems().indexOf(item as HTMLButtonElement);
      if (index >= 0 && index !== slashIndex) {
        slashIndex = index;
        paintActive();
      }
    });

    document.addEventListener('mousedown', (event) => {
      if (!slashOpen) return;
      const target = event.target as Node | null;
      if (target && menu.contains(target)) return;
      closeSlash();
    });

    window.addEventListener(
      'scroll',
      (event) => {
        // Scrolling inside the menu itself must not dismiss it.
        if (event.target instanceof Node && menu.contains(event.target)) return;
        if (slashOpen) closeSlash();
        updateBubble();
      },
      { passive: true, capture: true },
    );

    /* -- typing in the body ----------------------------------------------- */

    bodyEl.addEventListener('keydown', (event) => {
      // An IME's Enter or "/" belongs to the composition, not the editor.
      if (event.isComposing || event.keyCode === 229) return;

      if (slashOpen) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const visible = visibleItems();
          if (visible.length > 0) {
            slashIndex = (slashIndex + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length;
            paintActive();
          }
          return;
        }

        if (event.key === 'Enter' || event.key === 'Tab') {
          // With nothing to choose, fall through to a normal newline.
          if (visibleItems().length === 0) {
            closeSlash();
            return;
          }

          event.preventDefault();
          chooseActive();
          return;
        }

        if (event.key === 'Escape') {
          // Escape cancels the command rather than leaving "/head" in the page.
          event.preventDefault();
          discardCommand();
          return;
        }
      }

      if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const caret = caretRange();
        if (caret && !blockOf(caret.startContainer)?.closest('pre')) {
          closeSlash();
          slashAnchor = { node: caret.startContainer, offset: caret.startOffset };
          slashPending = true;
        }
      }

      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && /^[bie]$/i.test(event.key)) {
        event.preventDefault();

        const key = event.key.toLowerCase();
        if (key === 'e') wrapCode();
        else document.execCommand(key === 'b' ? 'bold' : 'italic');

        schedule();
        return;
      }

      if (event.key === 'Enter' && !event.shiftKey) {
        const selection = window.getSelection();
        const block = blockOf(selection?.anchorNode ?? null);

        if (block && /^H[1-6]$/.test(block.tagName) && selection && selection.rangeCount > 0) {
          // Enter splits a heading, as it does in Notion, instead of leaving
          // the rest of the line trapped in the heading.
          event.preventDefault();
          const range = selection.getRangeAt(0);
          const tail = document.createRange();
          tail.selectNodeContents(block);
          tail.setStart(range.endContainer, range.endOffset);

          const paragraph = document.createElement('p');
          paragraph.appendChild(tail.extractContents());
          if (!paragraph.textContent) paragraph.appendChild(document.createElement('br'));

          block.after(paragraph);
          placeCaret(paragraph, true);
          schedule();
        }
      }
    });

    bodyEl.addEventListener('input', () => {
      if (slashPending) {
        slashPending = false;
        slashOpen = false;
        updateSlash();
      } else if (slashOpen) {
        updateSlash();
      }

      schedule();
    });

    /* -- the bubble that appears over a selection ------------------------- */

    const bubble = article.querySelector<HTMLElement>('[data-format-bar]');

    const updateBubble = () => {
      if (!bubble) return;

      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
        bubble.hidden = true;
        return;
      }

      const range = selection.getRangeAt(0);
      if (!bodyEl.contains(range.commonAncestorContainer) || slashOpen) {
        bubble.hidden = true;
        return;
      }

      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        bubble.hidden = true;
        return;
      }

      bubble.hidden = false;

      const width = bubble.offsetWidth || 132;
      const height = bubble.offsetHeight || 34;
      const left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8));
      let top = rect.top - height - 8;
      if (top < 8) top = rect.bottom + 8;
      top = Math.max(8, Math.min(top, window.innerHeight - height - 8));

      bubble.style.left = `${left}px`;
      bubble.style.top = `${top}px`;
    };

    const wrapCode = () => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;

      const range = selection.getRangeAt(0);
      const code = document.createElement('code');
      code.appendChild(range.extractContents());
      range.insertNode(code);

      const after = document.createRange();
      after.setStartAfter(code);
      after.collapse(true);
      selection.removeAllRanges();
      selection.addRange(after);
    };

    bubble?.addEventListener('mousedown', (event) => event.preventDefault());

    bubble?.querySelectorAll<HTMLButtonElement>('[data-command]').forEach((button) => {
      button.addEventListener('click', () => {
        const command = button.dataset.command;
        bodyEl.focus();

        if (command === 'bold' || command === 'italic') {
          document.execCommand(command);
        } else if (command === 'code') {
          wrapCode();
        }

        schedule();
        updateBubble();
      });
    });

    document.addEventListener('selectionchange', updateBubble);

    /* -- title, tags, subject --------------------------------------------- */

    const plainPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text/plain');
      if (text == null) return;
      event.preventDefault();
      document.execCommand('insertText', false, text);
    };

    for (const element of [titleEl, descEl, bodyEl]) {
      if (!element) continue;
      element.addEventListener('paste', plainPaste);
      element.addEventListener('blur', flush);
    }

    for (const element of [titleEl, descEl]) {
      element?.addEventListener('input', schedule);
      element?.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') event.preventDefault();
      });
    }

    tagsEl?.addEventListener('input', schedule);
    tagsEl?.addEventListener('blur', flush);

    subjectEl?.addEventListener('change', () => {
      const band = subjectEl.selectedOptions[0]?.dataset.band || 'transparent';
      subjectDot?.style.setProperty('--band', band);
      schedule();
    });

    article.querySelector<HTMLButtonElement>('[data-focus-title]')?.addEventListener('click', () => {
      titleEl.focus();
      const range = document.createRange();
      range.selectNodeContents(titleEl);
      range.collapse(false);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });

    window.addEventListener('keydown', (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        flush();
      }
    });

    window.addEventListener('beforeunload', (event) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = '';
    });

    window.addEventListener('pagehide', flush);
  }
}
