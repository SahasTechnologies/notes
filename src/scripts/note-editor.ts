import hljs from 'highlight.js/lib/common';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  ChevronRight,
  Code,
  createElement,
  Heading1,
  Heading2,
  Heading3,
  GripVertical,
  Image,
  Lightbulb,
  List,
  ListChecks,
  ListOrdered,
  MessageSquare,
  Minus,
  Sigma,
  Table,
  TextQuote,
  Trash2,
  Type,
  Upload,
  type IconNode,
} from 'lucide';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { slugify } from '../lib/markdown';
import { renderMath, renderMathElement, renderMathPreview } from './math';

// VS Code Light+ colours, the same palette the server's Shiki blocks use. The
// theme is injected as a string so it never lands in the production CSS.
import hljsTheme from 'highlight.js/styles/vs.css?raw';

export function initNoteEditor(article: HTMLElement) {
  // Everything that can change the note checks this, so the read-only view is
  // genuinely read-only once Done is pressed.
  const isEditing = () => article.dataset.editable === 'true';
  // highlight.js ships a Visual Studio palette rather than VS Code's Light+,
  // so the tokens that differ are corrected to the Shiki theme used for the
  // server-rendered blocks.
  const LIGHT_PLUS_OVERRIDES = `
    .hljs-number { color: #098658 }
    .hljs-literal, .hljs-variable.language_ { color: #0000ff }
    .hljs-title.function_ { color: #795e26 }
    .hljs-title.class_, .hljs-title.class_.inherited__ { color: #267f99 }
    .hljs-type, .hljs-built_in { color: #267f99 }
    .hljs-variable { color: #001080 }
    .hljs-variable.constant_ { color: #0070c1 }
    .hljs-name, .hljs-tag { color: #800000 }
    .hljs-attr { color: #e50000 }
    .hljs-meta { color: #267f99 }
    .hljs-property { color: #001080 }
  `;

  const theme = document.createElement('style');
  theme.textContent = `${hljsTheme}\n${LIGHT_PLUS_OVERRIDES}`;
  document.head.appendChild(theme);

  const titleEl = article.querySelector<HTMLElement>('[data-title]');
  const bodyEl = article.querySelector<HTMLElement>('[data-body]');
  const noteIconInput = article.querySelector<HTMLInputElement>('input[name="note-icon"]');
  const statusEl = article.querySelector<HTMLElement>('[data-status]');
  const updatedEl = article.querySelector<HTMLElement>('[data-updated]');
  const readingEl = article.querySelector<HTMLElement>('[data-reading]');
  const breadcrumbTitle = article.querySelector<HTMLElement>('[data-breadcrumb-title]');
  let slug = article.dataset.slug ?? '';
  let newNote = article.dataset.new === 'true';
  const normalizeVersion = (value: unknown) => {
    if (!value) return '';
    const date = new Date(String(value));
    return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
  };
  let baseSyncedAt = normalizeVersion(article.dataset.syncedAt);
  let baseBody = '';
  let baseTitle = '';
  let contentApplied = false;
  let editRevision = 0;
  let blockDragActive = false;
  let listShortcut: { list: HTMLElement; item: HTMLElement; marker: string } | null = null;

  // CSS can see elements but not text nodes, so a block with words and a
  // trailing <br> looked empty. Mark the blocks that truly have no text and
  // let the placeholder style follow that mark.
  const syncPlaceholders = () => {
    if (!bodyEl) return;

    const mark = (element: Element | null) => {
      if (!(element instanceof HTMLElement)) return;
      const hasText = (element.textContent ?? '').trim() !== '';
      const hasOtherContent = element.querySelector(
        'img, picture, video, audio, iframe, canvas, input, hr, table, pre, blockquote, details, svg',
      );
      element.toggleAttribute('data-empty', !hasText && !hasOtherContent);
    };

    mark(titleEl);
    // The body hint belongs only to a body with no blocks. An empty list or a
    // seed paragraph shows its own hint, so the body must not draw a second
    // one over it.
    bodyEl.toggleAttribute('data-empty', bodyEl.children.length === 0);
    for (const child of Array.from(bodyEl.children)) {
      if (child.tagName === 'P') mark(child);
    }
    bodyEl.querySelectorAll('[data-placeholder]').forEach((element) => mark(element));
  };

  if (titleEl && bodyEl && statusEl && (slug || newNote)) {
    // The icon map is large, so the picker is only loaded when it is clicked.
    const notePicker = article.querySelector<HTMLElement>('.note-icon-edit [data-icon-picker]');
    const pickerTrigger = notePicker?.querySelector<HTMLButtonElement>('[data-icon-trigger]');

    pickerTrigger?.addEventListener(
      'click',
      () => {
        if (!notePicker || notePicker.dataset.iconReady === 'true' || notePicker.dataset.iconLoading === 'true') return;
        notePicker.dataset.iconLoading = 'true';

        void import('./icon-picker')
          .then(({ mountIconPickers }) => {
            mountIconPickers(article);
            delete notePicker.dataset.iconLoading;
            pickerTrigger.click();
          })
          .catch(() => {
            delete notePicker.dataset.iconLoading;
          });
      },
      { capture: true },
    );

    // The hint for the empty line kept below a box. It is editing chrome, so
    // it never goes into the saved note.
    const ROOM_HINT = "Type '/' for blocks";

    const turndown = new TurndownService({
      headingStyle: 'atx',
      hr: '---',
      bulletListMarker: '-',
      codeBlockStyle: 'fenced',
      emDelimiter: '_',
      strongDelimiter: '**',
    });
    const cleanImageBlock = (block: HTMLElement) => {
      const clone = block.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('.image-resize-handles').forEach((handle) => handle.remove());
      clone.classList.remove('is-image-selected', 'is-uploading', 'is-upload');
      clone.removeAttribute('contenteditable');
      clone.removeAttribute('tabindex');
      clone.removeAttribute('data-upload');
      const frame = clone.querySelector('.image-frame');
      if (frame) frame.replaceWith(...Array.from(frame.childNodes));
      clone.querySelectorAll('img').forEach((image) => {
        image.removeAttribute('draggable');
        image.removeAttribute('loading');
      });
      return clone.querySelector('img') ? clone.outerHTML : '';
    };

    const sealRuby = () => {
      if (!isEditing()) return;
      bodyEl.querySelectorAll<HTMLElement>('ruby rt, ruby rp').forEach((element) => {
        element.setAttribute('contenteditable', 'false');
      });
    };

    const cleanRubyMarkup = (root: ParentNode) => {
      root.querySelectorAll<HTMLElement>('rt[contenteditable], rp[contenteditable]').forEach((element) => {
        element.removeAttribute('contenteditable');
      });
    };

    // The empty-block mark is editing UI, so keep it out of saved HTML.
    const clearPlaceholderState = (root: HTMLElement) => {
      root.removeAttribute('data-empty');
      root.querySelectorAll('[data-empty]').forEach((element) => element.removeAttribute('data-empty'));
    };

    const unwrapTableScrollers = (root: ParentNode) => {
      root.querySelectorAll<HTMLElement>('.table-scroll').forEach((wrapper) => {
        wrapper.replaceWith(...Array.from(wrapper.childNodes));
      });
    };

    const cleanBlockMarkup = (node: HTMLElement) => {
      const clone = node.cloneNode(true) as HTMLElement;
      cleanRubyMarkup(clone);
      clearPlaceholderState(clone);
      unwrapTableScrollers(clone);
      return clone.outerHTML;
    };

    const cleanTable = (table: HTMLElement) => {
      const clone = table.cloneNode(true) as HTMLElement;
      clone.removeAttribute('contenteditable');
      clone.removeAttribute('class');
      cleanRubyMarkup(clone);
      clone.querySelectorAll('th, td').forEach((cell) => {
        cell.classList.remove('is-cell-selected');
        cell.removeAttribute('class');
        cell.removeAttribute('contenteditable');
        cell.removeAttribute('data-placeholder');
        cell.removeAttribute('data-empty');
      });
      return clone.outerHTML;
    };

    // Maths is stored as LaTeX, so the formula survives a save and can be
    // exported again. The KaTeX output inside the element is ignored.
    turndown.addRule('mathBlock', {
      filter: (node) => node.nodeName === 'DIV' && node.classList.contains('math-block'),
      replacement: (_content, node) => `\n\n\\[\n${(node as HTMLElement).dataset.tex ?? ''}\n\\]\n\n`,
    });
    turndown.addRule('mathInline', {
      filter: (node) => node.nodeName === 'SPAN' && node.classList.contains('math'),
      replacement: (_content, node) => `\\(${(node as HTMLElement).dataset.tex ?? ''}\\)`,
    });

    // Image alignment and width, and per-cell table colours, have no plain
    // Markdown syntax. Keep those blocks as safe HTML so they round-trip.
    turndown.addRule('imageBlock', {
      filter: (node) => node.nodeName === 'DIV' && node.classList.contains('image-block'),
      replacement: (_content, node) => {
        const html = cleanImageBlock(node as HTMLElement);
        return html ? `\n\n${html}\n\n` : '';
      },
    });
    turndown.use(gfm);
    // Add this after the GFM plugin, or its Markdown table rule wins and the
    // cell colours are lost on save.
    turndown.addRule('tableHtml', {
      filter: ['table'],
      replacement: (_content, node) => `\n\n${cleanTable(node as HTMLElement)}\n\n`,
    });
    turndown.remove(['script', 'style']);

    // A toggle is a <details> element in Markdown too, so keep the HTML whole.
    turndown.addRule('detailsHtml', {
      filter: ['details'],
      replacement: (_content, node) => {
        const clone = (node as HTMLElement).cloneNode(true) as HTMLElement;
        cleanRubyMarkup(clone);
        clearPlaceholderState(clone);
        unwrapTableScrollers(clone);
        return `\n\n${clone.outerHTML}\n\n`;
      },
    });

    // Callouts and syllabus points have no Markdown syntax; the styled div is
    // the content.
    turndown.addRule('callout', {
      filter: (node) => node.nodeName === 'DIV' && node.classList.contains('callout'),
      replacement: (_content, node) => `\n\n${cleanBlockMarkup(node as HTMLElement)}\n\n`,
    });
    turndown.addRule('syllabusPoint', {
      filter: (node) => node.nodeName === 'DIV' && node.classList.contains('syllabus-point'),
      replacement: (_content, node) => `\n\n${cleanBlockMarkup(node as HTMLElement)}\n\n`,
    });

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
    // A to-do with no text cannot round-trip: GFM renders a lone "- [ ]" as
    // literal text, so the empty placeholder is left out of the saved file.
    turndown.addRule('emptyTask', {
      filter: (node) =>
        node.nodeName === 'LI' &&
        Boolean(node.querySelector('input[type="checkbox"]')) &&
        !(node.textContent ?? '').trim(),
      replacement: () => '',
    });
    // The empty line kept below a box is editing chrome, not note content.
    turndown.addRule('emptyRoom', {
      filter: (node) =>
        node.nodeName === 'P' &&
        (node as HTMLElement).dataset.placeholder === ROOM_HINT &&
        !(node.textContent ?? '').trim(),
      replacement: () => '',
    });
    // A <br> inside a table cell would start a new line and break the GFM
    // table, so an empty cell stays on its row as a single space.
    turndown.addRule('tableBreak', {
      filter: (node) => node.nodeName === 'BR' && Boolean(node.parentElement?.closest('th, td')),
      replacement: () => ' ',
    });
    turndown.addRule('boldTag', { filter: ['b'], replacement: (content) => `**${content}**` });
    turndown.addRule('italicTag', { filter: ['i'], replacement: (content) => `_${content}_` });
    // A highlight has no Markdown syntax. Keep the tag so the subject colour
    // still shows after a save and a reload.
    turndown.addRule('highlightMark', {
      filter: ['mark'],
      replacement: (content) => `<mark>${content}</mark>`,
    });
    // Ruby readings have no Markdown syntax. Keep the whole element as HTML so
    // the reading survives a save, a reload and the Markdown download.
    turndown.addRule('rubyReading', {
      filter: ['ruby'],
      replacement: (_content, node) => {
        const clone = (node as HTMLElement).cloneNode(true) as HTMLElement;
        clone.removeAttribute('contenteditable');
        clone.querySelectorAll('[contenteditable]').forEach((element) => element.removeAttribute('contenteditable'));
        return clone.outerHTML;
      },
    });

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

    type LatestNote = {
      title: string;
      body: string;
      html: string;
      icon: string;
      updated?: string;
      synced_at?: string;
    };

    const fetchLatest = async (): Promise<LatestNote | null> => {
      if (!slug || newNote) return null;
      const response = await fetch(`/api/notes?slug=${encodeURIComponent(slug)}`, {
        cache: 'no-store',
      });
      if (!response.ok) return null;
      const result = (await response.json().catch(() => ({}))) as { note?: LatestNote };
      return result.note ?? null;
    };

    const nodePath = (root: Node, node: Node): number[] | null => {
      const path: number[] = [];
      let current: Node | null = node;
      while (current && current !== root) {
        const parent = current.parentNode;
        if (!parent) return null;
        path.unshift(Array.prototype.indexOf.call(parent.childNodes, current));
        current = parent;
      }
      return current === root ? path : null;
    };

    const nodeFromPath = (root: Node, path: number[]): Node | null => {
      let current: Node | null = root;
      for (const index of path) {
        current = current?.childNodes[index] ?? null;
        if (!current) return null;
      }
      return current;
    };

    type SelectionSnapshot = {
      root: HTMLElement;
      start: number[];
      startOffset: number;
      end: number[];
      endOffset: number;
    };

    // A refresh can replace the body while the caret is in it. Remember where
    // the caret is so the next letter still lands in the same place.
    const captureSelection = (): SelectionSnapshot | null => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return null;
      const range = selection.getRangeAt(0);
      const active = document.activeElement;
      const root =
        (active === bodyEl || bodyEl.contains(active)) && bodyEl.contains(range.startContainer) && bodyEl.contains(range.endContainer)
          ? bodyEl
          : active === titleEl && titleEl.contains(range.startContainer) && titleEl.contains(range.endContainer)
            ? titleEl
            : null;
      if (!root) return null;
      const start = nodePath(root, range.startContainer);
      const end = nodePath(root, range.endContainer);
      if (!start || !end) return null;
      return { root, start, startOffset: range.startOffset, end, endOffset: range.endOffset };
    };

    const restoreSelection = (snapshot: SelectionSnapshot | null) => {
      if (!snapshot) return;
      const start = nodeFromPath(snapshot.root, snapshot.start);
      const end = nodeFromPath(snapshot.root, snapshot.end);
      if (!start || !end) return;
      const maxOffset = (node: Node) =>
        node.nodeType === Node.TEXT_NODE ? (node.textContent ?? '').length : node.childNodes.length;
      const range = document.createRange();
      try {
        range.setStart(start, Math.min(snapshot.startOffset, maxOffset(start)));
        range.setEnd(end, Math.min(snapshot.endOffset, maxOffset(end)));
      } catch {
        return;
      }
      const selection = window.getSelection();
      if (!selection) return;
      selection.removeAllRanges();
      selection.addRange(range);
    };

    const applyLatest = (latest: LatestNote, announce = false, force = false) => {
      const changed = normalizeVersion(latest.synced_at) !== baseSyncedAt;
      const nextBody = latest.body ?? '';
      const nextTitle = latest.title ?? '';
      // An idle check often brings back the same text. Leave the live editor
      // alone, so its caret and scroll position never move.
      if (!force && contentApplied && nextBody === baseBody && nextTitle === baseTitle) {
        if (noteIconInput && latest.icon) noteIconInput.value = latest.icon;
        baseSyncedAt = normalizeVersion(latest.synced_at);
        article.dataset.syncedAt = baseSyncedAt;
        if (announce && changed) setStatus('Latest version loaded', 'saved');
        return;
      }

      const scroller = bodyEl.closest<HTMLElement>('.main');
      const scrollTop = scroller?.scrollTop ?? 0;
      const scrollLeft = scroller?.scrollLeft ?? 0;
      const caret = captureSelection();

      if (rubyPopover && !rubyPopover.hidden) closeRubyPopover();
      titleEl.textContent = latest.title;
      bodyEl.innerHTML = latest.html || '';
      renderMath(bodyEl);
      listShortcut = null;
      if (isEditing()) ensureEditableBody();
      syncPlaceholders();
      sealRuby();
      upgradeImages();
      syncImageBaseline();
      restoreSelection(caret);
      if (scroller) {
        scroller.scrollTop = scrollTop;
        scroller.scrollLeft = scrollLeft;
      }
      contentApplied = true;
      if (noteIconInput && latest.icon) noteIconInput.value = latest.icon;

      baseBody = latest.body ?? '';
      baseTitle = latest.title;
      baseSyncedAt = normalizeVersion(latest.synced_at);
      article.dataset.syncedAt = baseSyncedAt;
      dirty = false;

      if (readingEl) {
        const words = (latest.body ?? '').split(/\s+/).filter(Boolean).length;
        readingEl.textContent = readingTime(words);
      }
      if (updatedEl && latest.updated) {
        const date = new Date(`${latest.updated}T00:00:00Z`);
        updatedEl.textContent = `Updated ${date.toLocaleDateString('en-AU', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        })}`;
      }
      if (breadcrumbTitle) breadcrumbTitle.textContent = latest.title;
      const suffix = document.title.includes(' · ')
        ? document.title.slice(document.title.lastIndexOf(' · '))
        : ' · notes';
      document.title = `${latest.title}${suffix}`;

      if (announce && changed) setStatus('Latest version loaded', 'saved');
    };

    const refreshFromServer = async ({ announce = false } = {}) => {
      if (!slug || newNote || saving || activeUploads > 0 || blockDragActive) return false;
      // Never throw away text the person has not saved yet.
      if (dirty) return false;

      try {
        const latest = await fetchLatest();
        if (!latest) return false;
        // A keystroke can land while the request is in flight; do not replace
        // it with the older server copy.
        if (dirty || saving || activeUploads > 0) return false;
        applyLatest(latest, announce);
        return true;
      } catch {
        return false;
      }
    };

    const save = async () => {
      if (!dirty) return;
      // A drag is transient editing UI. Wait for the block to settle so the
      // placeholder and the lifted copy are never written as note text.
      if (blockDragActive) return;
      // A slash command is transient editing UI, not page content: wait until
      // it is applied or dismissed before writing the file.
      if (slashOpen || slashPending) return;
      // Do not save the upload placeholder as note text.
      if (activeUploads > 0) return;
      if (saving) {
        pending = true;
        return;
      }

      saving = true;
      dirty = false;
      setStatus('Saving…', 'saving');

      wrapBareText();
      const saveRevision = editRevision;
      const imagesBeforeSave = new Set(imageUrls);
      const body = turndown.turndown(bodyEl.innerHTML).trim();
      const title = (titleEl.textContent ?? '').trim() || 'Untitled';
      const targetSlug = slug || slugify(title);

      const payload = {
        title,
        slug: targetSlug,
        originalSlug: slug,
        overwrite: !newNote,
        baseSyncedAt,
        baseBody,
        baseTitle,
        subject: article.dataset.subject ?? '',
        page: article.dataset.page ?? '',
        icon: noteIconInput?.value ?? 'FileText',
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
          code?: string;
          updated?: string;
          slug?: string;
          synced_at?: string;
          merged?: boolean;
          title?: string;
          body?: string;
          html?: string;
        };

        if (!response.ok || !result.ok) {
          if (response.status === 409 && result.code === 'conflict') {
            dirty = true;
            setStatus('This note changed in the same place elsewhere. Your text is still here, and the newer version was not overwritten.', 'error');
            return;
          }
          throw new Error(result.error || 'Could not save.');
        }

        const wasMerged = result.merged === true;
        const canApplyMerge = saveRevision === editRevision;
        const effectiveTitle = wasMerged ? result.title ?? payload.title : payload.title;
        const effectiveBody = wasMerged ? result.body ?? body : body;
        const savedVersion = normalizeVersion(result.synced_at);
        if (savedVersion && canApplyMerge) {
          baseSyncedAt = savedVersion;
          article.dataset.syncedAt = savedVersion;
        }
        if (wasMerged && !canApplyMerge) {
          dirty = true;
        }
        if (wasMerged && canApplyMerge && result.title && result.html) {
          const mergedBody = result.body ?? body;
          if (result.title === title && mergedBody === body) {
            // The merged text is what is already on screen; keep the DOM and
            // the caret untouched.
            baseBody = effectiveBody;
            baseTitle = effectiveTitle;
          } else {
            applyLatest(
              {
                title: result.title,
                body: mergedBody,
                html: result.html,
                icon: noteIconInput?.value ?? 'FileText',
                updated: result.updated,
                synced_at: result.synced_at,
              },
              false,
            );
          }
        } else if (!wasMerged) {
          baseBody = effectiveBody;
          baseTitle = effectiveTitle;
        }

        if (newNote) {
          slug = result.slug || targetSlug;
          newNote = false;
          article.dataset.slug = slug;
          article.dataset.new = 'false';
          window.history.replaceState(null, '', `/wiki/${slug}`);
        }

        const words = effectiveBody.split(/\s+/).filter(Boolean).length;
        if (readingEl) readingEl.textContent = readingTime(words);
        if (breadcrumbTitle) breadcrumbTitle.textContent = effectiveTitle;

        const suffix = document.title.includes(' · ')
          ? document.title.slice(document.title.lastIndexOf(' · '))
          : ' · notes';
        document.title = `${effectiveTitle}${suffix}`;
        document.querySelectorAll<HTMLElement>(`a[href="/wiki/${slug}"] .subpage-title`).forEach((element) => {
          element.textContent = effectiveTitle;
        });
        if (updatedEl && result.updated) {
          const date = new Date(`${result.updated}T00:00:00Z`);
          updatedEl.textContent = `Updated ${date.toLocaleDateString('en-AU', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC',
          })}`;
        }

        // The read-only view is still on screen behind the editor; keep its
        // icon in step with what was just written.
        const iconEl = article.querySelector<HTMLElement>('[data-note-icon]');
        const previewSvg = article.querySelector<SVGElement>('[data-icon-preview] svg');
        if (iconEl && previewSvg) {
          const clone = previewSvg.cloneNode(true) as SVGElement;
          clone.setAttribute('width', '26');
          clone.setAttribute('height', '26');
          clone.setAttribute('stroke-width', '1.7');
          iconEl.replaceChildren(clone);
        }

        // A normal save is safe to clean up even if the person typed while it
        // was in flight, as long as the saved body and the live body both no
        // longer show the image. A deferred merge is not safe: the server copy
        // may still contain the image until the next sync applies it.
        if (canApplyMerge || !wasMerged) {
          const currentImages = collectImageUrls();
          const removedImages = [...imagesBeforeSave].filter(
            (url) => !currentImages.has(url) && !body.includes(url),
          );
          imageUrls = currentImages;
          for (const url of removedImages) void deleteImageFromHost(url);
        }

        if (wasMerged && !canApplyMerge) {
          setStatus('Saved newer changes; syncing your latest edit…', 'saving');
        } else {
          setStatus(wasMerged ? 'Saved and synced newer changes' : 'Saved', 'saved');
        }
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
      if (!isEditing()) return;
      editRevision += 1;
      dirty = true;
      window.clearTimeout(timer);
      if (!slashOpen && !slashPending) timer = window.setTimeout(() => void save(), 800);
    };

    const flush = () => {
      window.clearTimeout(timer);
      void save();
    };

    const IDLE_REFRESH_MS = 45_000;
    let idleTimer: number | undefined;

    const resetIdleRefresh = () => {
      window.clearTimeout(idleTimer);
      if (!isEditing()) return;
      idleTimer = window.setTimeout(() => {
        // Only pull a newer copy while there are no local changes to protect.
        if (dirty || saving || activeUploads > 0) return;
        void refreshFromServer({ announce: true });
      }, IDLE_REFRESH_MS);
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
        if (/^(P|H1|H2|H3|H4|H5|H6|LI|SUMMARY|BLOCKQUOTE|PRE|DIV)$/.test(element.tagName)) return element;
        element = element.parentElement;
      }

      return null;
    };

    const within = (node: Node | null, selector: string) => {
      const element = node instanceof HTMLElement ? node : (node?.parentElement ?? null);
      return Boolean(element?.closest(selector));
    };

    const topLevel = (element: HTMLElement | null): HTMLElement | null => {
      let current = element;
      while (current?.parentElement && current.parentElement !== bodyEl) current = current.parentElement;
      return current && current !== bodyEl ? current : null;
    };

    // Find the direct child of the note body for any node. This also works for
    // blocks that blockOf() does not recognise, such as dividers.
    const topLevelOfNode = (node: Node | null): HTMLElement | null => {
      let element = node instanceof HTMLElement ? node : (node?.parentElement ?? null);
      while (element && element.parentElement !== bodyEl) element = element.parentElement;
      return element && element.parentElement === bodyEl ? element : null;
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

    // Markdown-style list shortcuts: "1. " starts a numbered list, and "- ",
    // "* " or "+ " starts a bullet list. Keep the marker so Backspace at the
    // start of the item can turn the list back into that paragraph.
    const tryListShortcut = () => {
      if (!isEditing()) return;
      const range = caretRange();
      if (!range) return;
      const block = topLevelOfNode(range.startContainer);
      if (!block || block.tagName !== 'P' || block.parentElement !== bodyEl) return;
      if (!block.contains(range.startContainer)) return;

      const text = (block.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\u200b/g, '');
      const match = text.match(/^(?:(\d{1,9})[.)]|[-*+])\s$/);
      if (!match) return;

      const tail = document.createRange();
      tail.selectNodeContents(block);
      tail.setStart(range.startContainer, range.startOffset);
      if (tail.toString().replace(/\u00a0/g, ' ') !== '') return;

      const list = document.createElement(match[1] ? 'ol' : 'ul');
      const item = document.createElement('li');
      item.appendChild(document.createElement('br'));
      list.appendChild(item);
      block.replaceWith(list);
      placeCaret(item, true);
      listShortcut = { list, item, marker: text.slice(0, -1) };
      syncPlaceholders();
    };

    // Backspace at the start of the auto-created item undoes the shortcut and
    // puts the typed marker back, so a literal "1. " or "- " still works.
    const undoListShortcut = () => {
      const state = listShortcut;
      if (!state) return false;
      if (!state.list.isConnected || !state.item.isConnected || state.list.children.length !== 1) {
        listShortcut = null;
        return false;
      }

      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return false;
      const range = selection.getRangeAt(0);
      if (!state.item.contains(range.startContainer)) return false;

      const before = document.createRange();
      before.selectNodeContents(state.item);
      before.setEnd(range.startContainer, range.startOffset);
      if (before.toString() !== '') return false;

      const paragraph = document.createElement('p');
      const marker = document.createTextNode(`${state.marker} `);
      paragraph.appendChild(marker);
      const children = Array.from(state.item.childNodes);
      children.forEach((node, index) => {
        if (node.nodeName === 'BR' && index === children.length - 1) return;
        paragraph.appendChild(node.cloneNode(true));
      });

      state.list.replaceWith(paragraph);
      const caret = document.createRange();
      caret.setStart(marker, marker.length);
      caret.collapse(true);
      selection.removeAllRanges();
      selection.addRange(caret);
      listShortcut = null;
      syncPlaceholders();
      resetIdleRefresh();
      schedule();
      return true;
    };

    const emptyParagraph = () => {
      const paragraph = document.createElement('p');
      paragraph.appendChild(document.createElement('br'));
      return paragraph;
    };

    // The line below a box needs its own hint: syncPlaceholders only marks
    // top-level paragraphs, so a nested line would stay blank without this.
    const roomParagraph = () => {
      const paragraph = emptyParagraph();
      paragraph.dataset.placeholder = ROOM_HINT;
      return paragraph;
    };

    // A browser can leave the first typed line as a bare text node. Wrap it in
    // a paragraph so every block has an element that can be moved by its handle.
    // Moving the node breaks the live selection, so put the caret back where it
    // was. Without this, the next letter is typed before the first one.
    const wrapBareText = () => {
      const selection = window.getSelection();
      const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
      const saved = range
        ? {
            startContainer: range.startContainer,
            startOffset: range.startOffset,
            endContainer: range.endContainer,
            endOffset: range.endOffset,
          }
        : null;
      let restore = false;
      let lastWrapped: ChildNode | null = null;
      const caretAtRoot =
        saved?.startContainer === bodyEl && saved.startOffset === saved.endOffset;

      for (const node of Array.from(bodyEl.childNodes)) {
        if (node.nodeType !== Node.TEXT_NODE || !(node.textContent ?? '').trim()) continue;
        const paragraph = document.createElement('p');
        node.replaceWith(paragraph);
        paragraph.appendChild(node);
        lastWrapped = node;
        if (saved && (saved.startContainer === node || saved.endContainer === node)) restore = true;
      }

      if (!selection) return;

      if (restore && saved?.startContainer.isConnected && saved.endContainer.isConnected) {
        const restored = document.createRange();
        restored.setStart(saved.startContainer, saved.startOffset);
        restored.setEnd(saved.endContainer, saved.endOffset);
        selection.removeAllRanges();
        selection.addRange(restored);
        return;
      }

      // Chromium leaves the caret at the root when it inserts the first line as
      // bare text. Put it after that text, inside its new paragraph.
      if (caretAtRoot && lastWrapped?.isConnected) {
        const restored = document.createRange();
        restored.selectNodeContents(lastWrapped);
        restored.collapse(false);
        selection.removeAllRanges();
        selection.addRange(restored);
      }
    };

    // An empty contenteditable root has no line for a caret or placeholder.
    // Give it a paragraph before typing, so the first letter stays in place.
    const ensureEditableBody = () => {
      if (!isEditing()) return;
      if (bodyEl.childElementCount > 0 || (bodyEl.textContent ?? '').trim()) return;
      bodyEl.replaceChildren(emptyParagraph());
    };

    // The seed paragraph and the empty lines below boxes are editing chrome,
    // not note content.
    const clearEmptySeed = () => {
      bodyEl.querySelectorAll<HTMLElement>('p[data-placeholder]').forEach((paragraph) => {
        if (paragraph.dataset.placeholder !== ROOM_HINT) return;
        if ((paragraph.textContent ?? '').trim() || paragraph.childNodes.length > 1) return;
        if (paragraph.firstElementChild && paragraph.firstElementChild.tagName !== 'BR') return;
        paragraph.remove();
      });

      const only = bodyEl.childElementCount === 1 ? bodyEl.firstElementChild : null;
      if (!only || only.tagName !== 'P' || (only.textContent ?? '').trim()) return;
      if (only.childNodes.length > 1) return;
      if (only.firstElementChild && only.firstElementChild.tagName !== 'BR') return;
      only.remove();
    };

    if (isEditing()) ensureEditableBody();
    syncPlaceholders();
    sealRuby();

    // A table keeps the same empty line below it, so there is a place to type
    // outside the table and the block hint shows. A table nested in a list item
    // has the item around it to hold the caret, so it gets no line of its own.
    const ensureRoomAfterTable = () => {
      if (!isEditing()) return;
      const selection = window.getSelection();
      const anchor = selection?.anchorNode ?? null;
      const element = anchor instanceof Element ? anchor : (anchor?.parentElement ?? null);
      const table = element?.closest<HTMLElement>('table') ?? null;
      if (!table || !bodyEl.contains(table)) return;

      const block = topLevel(table);
      if (!block || block.parentElement !== bodyEl) return;

      const next = block.nextElementSibling;
      if (!next || next.matches('.table-scroll, table')) {
        block.after(roomParagraph());
        syncPlaceholders();
      }
    };

    // A boxed block (a callout or a syllabus point) keeps one empty paragraph
    // below it so the caret has somewhere to go without adding another line
    // inside the box.
    const ensureRoomAfterBox = () => {
      if (!isEditing()) return;
      const selection = window.getSelection();
      const anchor = selection?.anchorNode ?? null;
      const element = anchor instanceof Element ? anchor : (anchor?.parentElement ?? null);
      const box = element?.closest<HTMLElement>('.callout, .syllabus-point') ?? null;
      if (!box || !bodyEl.contains(box)) return;

      const next = box.nextElementSibling;
      if (!next || next.matches('.callout, .syllabus-point')) {
        box.after(roomParagraph());
        syncPlaceholders();
      }
    };

    /* -- code blocks: language and VS Code colours ------------------------ */

    const LANGUAGES: { id: string; label: string }[] = [
      { id: 'text', label: 'Plain text' },
      { id: 'js', label: 'JavaScript' },
      { id: 'ts', label: 'TypeScript' },
      { id: 'jsx', label: 'JSX' },
      { id: 'tsx', label: 'TSX' },
      { id: 'python', label: 'Python' },
      { id: 'html', label: 'HTML' },
      { id: 'css', label: 'CSS' },
      { id: 'json', label: 'JSON' },
      { id: 'bash', label: 'Bash' },
      { id: 'sql', label: 'SQL' },
      { id: 'java', label: 'Java' },
      { id: 'c', label: 'C' },
      { id: 'cpp', label: 'C++' },
      { id: 'csharp', label: 'C#' },
      { id: 'go', label: 'Go' },
      { id: 'rust', label: 'Rust' },
      { id: 'ruby', label: 'Ruby' },
      { id: 'php', label: 'PHP' },
      { id: 'md', label: 'Markdown' },
      { id: 'yaml', label: 'YAML' },
      { id: 'xml', label: 'XML' },
      { id: 'diff', label: 'Diff' },
      { id: 'ini', label: 'TOML / INI' },
    ];

    // Fence aliases that are common in hand-written notes but not in our picker.
    const LANGUAGE_ALIASES: Record<string, string> = {
      javascript: 'js',
      typescript: 'ts',
      py: 'python',
      shell: 'bash',
      sh: 'bash',
      console: 'bash',
      cs: 'csharp',
      'c#': 'csharp',
      'c++': 'cpp',
      markdown: 'md',
      yml: 'yaml',
      plaintext: 'text',
      plain: 'text',
      txt: 'text',
    };

    const languageOf = (pre: HTMLElement) => {
      const code = pre.querySelector('code');
      const fromClass = code?.className.match(/language-([\w+#.-]+)/i)?.[1] ?? '';
      const raw = (pre.dataset.language || fromClass).trim().toLowerCase();
      const id = LANGUAGE_ALIASES[raw] ?? raw;
      return LANGUAGES.some((entry) => entry.id === id) ? id : 'text';
    };

    const plainCode = (pre: HTMLElement) => {
      const code = pre.querySelector('code');
      if (!code) return;
      code.textContent = codeBlockText(pre).replace(/\n+$/, '');
      code.className = '';
    };

    const highlightCode = (pre: HTMLElement) => {
      const code = pre.querySelector('code');
      if (!code) return;

      const language = languageOf(pre);
      // Plain text keeps whatever line breaks the contenteditable wrote.
      if (language === 'text' || !hljs.getLanguage(language)) return;

      const source = codeBlockText(pre).replace(/\n+$/, '');
      if (!source.trim()) return;

      const html = hljs.highlight(source, { language, ignoreIllegals: true }).value;
      if (code.innerHTML === html) return;

      code.innerHTML = html;
      code.className = `hljs language-${language}`;
      pre.dataset.language = language;
    };

    const chip = document.createElement('div');
    chip.className = 'code-lang';
    chip.hidden = true;

    const chipTrigger = document.createElement('button');
    chipTrigger.type = 'button';
    chipTrigger.className = 'code-lang-trigger';
    chipTrigger.setAttribute('aria-haspopup', 'listbox');
    chipTrigger.setAttribute('aria-expanded', 'false');
    chipTrigger.setAttribute('aria-label', 'Code language');

    const chipLabel = document.createElement('span');
    chipLabel.className = 'code-lang-label';
    const chipChevron = createElement(ChevronDown);
    chipChevron.setAttribute('width', '13');
    chipChevron.setAttribute('height', '13');
    chipChevron.setAttribute('stroke-width', '1.9');
    chipTrigger.append(chipLabel, chipChevron);

    const chipList = document.createElement('div');
    chipList.className = 'code-lang-list';
    chipList.setAttribute('role', 'listbox');
    chipList.setAttribute('aria-label', 'Code languages');
    chipList.hidden = true;

    const chipOptions = LANGUAGES.map((language) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'code-lang-option';
      option.dataset.lang = language.id;
      option.setAttribute('role', 'option');
      option.textContent = language.label;
      chipList.appendChild(option);
      return option;
    });

    chip.append(chipTrigger, chipList);
    document.body.appendChild(chip);

    let chipPre: HTMLElement | null = null;
    let chipLocked = false;
    let chipIndex = 0;

    const preAtCaret = (): HTMLElement | null => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return null;

      const node = selection.getRangeAt(0).startContainer;
      const element = node instanceof HTMLElement ? node : (node.parentElement ?? null);
      const pre = element?.closest('pre') ?? null;
      return pre && bodyEl.contains(pre) ? pre : null;
    };

    const paintChip = () => {
      const id = chipPre ? languageOf(chipPre) : 'text';
      chipLabel.textContent = LANGUAGES.find((entry) => entry.id === id)?.label ?? 'Plain text';
      chipIndex = Math.max(0, LANGUAGES.findIndex((entry) => entry.id === id));

      chipOptions.forEach((option, index) => {
        const active = index === chipIndex;
        option.classList.toggle('is-active', active);
        option.setAttribute('aria-selected', String(active));
      });
    };

    const placeChip = (pre: HTMLElement) => {
      const rect = pre.getBoundingClientRect();
      chip.style.top = `${Math.max(8, Math.min(rect.top + 6, window.innerHeight - 36))}px`;
      chip.style.left = `${Math.max(8, rect.right - chip.offsetWidth - 8)}px`;
    };

    const updateChip = () => {
      if (!isEditing()) {
        chip.hidden = true;
        chipPre = null;
        return;
      }
      if (chipLocked) return;

      const pre = preAtCaret();
      if (!pre) {
        chip.hidden = true;
        chipPre = null;
        return;
      }

      chipPre = pre;
      chip.hidden = false;
      paintChip();
      placeChip(pre);
    };

    const closeLanguages = () => {
      chipList.hidden = true;
      chipTrigger.setAttribute('aria-expanded', 'false');
      chip.classList.remove('is-above');
      chipLocked = false;
      updateChip();
    };

    const applyLanguage = (language: string) => {
      if (!isEditing()) return;
      const pre = chipPre;
      if (!pre) return;

      if (language === 'text') {
        delete pre.dataset.language;
        plainCode(pre);
      } else {
        pre.dataset.language = language;
        highlightCode(pre);
      }

      chipList.hidden = true;
      chipTrigger.setAttribute('aria-expanded', 'false');
      chipLocked = false;
      schedule();
      updateChip();
    };

    const openLanguages = () => {
      chipLocked = true;
      paintChip();
      chipList.hidden = false;
      chipTrigger.setAttribute('aria-expanded', 'true');

      // Near the bottom of the window the list opens upwards instead of
      // running off the viewport.
      chip.classList.remove('is-above');
      const chipRect = chip.getBoundingClientRect();
      if (chipRect.top + chipList.offsetHeight + 12 > window.innerHeight) {
        chip.classList.add('is-above');
      }

      const active = chipOptions[chipIndex];
      if (active) {
        const listRect = chipList.getBoundingClientRect();
        const optionRect = active.getBoundingClientRect();
        if (optionRect.bottom > listRect.bottom || optionRect.top < listRect.top) {
          active.scrollIntoView({ block: 'nearest' });
        }
      }
    };

    chip.addEventListener('mousedown', () => {
      chipLocked = true;
    });

    chipTrigger.addEventListener('click', () => {
      if (chipList.hidden) openLanguages();
      else closeLanguages();
    });

    chipList.addEventListener('click', (event) => {
      const option = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-lang]');
      if (option?.dataset.lang) applyLanguage(option.dataset.lang);
    });

    chip.addEventListener('keydown', (event) => {
      if (chipList.hidden) {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          openLanguages();
        }
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        closeLanguages();
        return;
      }

      if (event.key === 'Enter') {
        event.preventDefault();
        applyLanguage(LANGUAGES[chipIndex].id);
        return;
      }

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        chipIndex = (chipIndex + (event.key === 'ArrowDown' ? 1 : -1) + LANGUAGES.length) % LANGUAGES.length;
        chipOptions.forEach((option, index) => {
          const active = index === chipIndex;
          option.classList.toggle('is-active', active);
          option.setAttribute('aria-selected', String(active));
        });
        chipOptions[chipIndex]?.scrollIntoView({ block: 'nearest' });
      }
    });

    document.addEventListener('mousedown', (event) => {
      if (chip.hidden || !(event.target instanceof Node) || chip.contains(event.target)) return;
      if (!chipList.hidden) closeLanguages();
    });

    // Recolour when the caret leaves a block, never mid-keystroke: rewriting
    // the block while the caret sits in it would break undo and the selection.
    bodyEl.addEventListener('focusout', (event) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const pre = target?.closest('pre') ?? null;
      if (!pre || !bodyEl.contains(pre)) return;

      const next = event.relatedTarget as Node | null;
      if (next && pre.contains(next)) return;
      highlightCode(pre);
    });

    document.addEventListener('selectionchange', updateChip);
    window.addEventListener('scroll', updateChip, { passive: true, capture: true });
    window.addEventListener('resize', updateChip);

    bodyEl.querySelectorAll<HTMLElement>('pre').forEach(highlightCode);

    // The rendered page marks task checkboxes disabled since it is read-only;
    // in the editor they are live controls that write [x] back to the file.
    bodyEl.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((checkbox) => {
      checkbox.disabled = !isEditing();
    });

    // The serialized HTML turndown reads only carries attributes, so mirror a
    // clicked checkbox onto the checked attribute before the next save.
    bodyEl.addEventListener('change', (event) => {
      const target = event.target;
      if (
        isEditing() &&
        target instanceof HTMLInputElement &&
        target.type === 'checkbox' &&
        bodyEl.contains(target)
      ) {
        target.toggleAttribute('checked', target.checked);
        schedule();
      }
    });

    /* -- the slash menu --------------------------------------------------- */

    type BlockId =
      | 'text'
      | 'h1'
      | 'h2'
      | 'h3'
      | 'todo'
      | 'ul'
      | 'ol'
      | 'toggle'
      | 'quote'
      | 'callout'
      | 'syllabus'
      | 'divider'
      | 'table'
      | 'equation'
      | 'code'
      | 'image';

    const ALIASES: Record<BlockId, string> = {
      text: 'paragraph',
      h1: 'h1 title',
      h2: 'h2 subtitle',
      h3: 'h3 subtitle',
      todo: 'todo to-do task checkbox check',
      ul: 'ul bullet list',
      ol: 'ol numbered list',
      toggle: 'collapse details dropdown',
      quote: 'blockquote citation',
      callout: 'note tip warning info',
      syllabus: 'syllabus point exam lightbulb',
      divider: 'hr rule separator',
      table: 'grid rows columns cells',
      equation: 'maths math chemistry latex formula ce',
      code: 'snippet pre mono',
      image: 'picture photo media',
    };

    type BlockGroup = 'basic' | 'media';

    const BLOCKS: { id: BlockId; title: string; hint: string; icon: IconNode; group: BlockGroup }[] = [
      { id: 'text', title: 'Text', hint: 'Just start writing with plain text.', icon: Type, group: 'basic' },
      { id: 'h1', title: 'Heading 1', hint: 'Big section heading.', icon: Heading1, group: 'basic' },
      { id: 'h2', title: 'Heading 2', hint: 'Medium section heading.', icon: Heading2, group: 'basic' },
      { id: 'h3', title: 'Heading 3', hint: 'Small section heading.', icon: Heading3, group: 'basic' },
      { id: 'todo', title: 'To-do list', hint: 'Track tasks with a checkbox.', icon: ListChecks, group: 'basic' },
      { id: 'ul', title: 'Bulleted list', hint: 'Create a simple bulleted list.', icon: List, group: 'basic' },
      { id: 'ol', title: 'Numbered list', hint: 'Create a list with numbering.', icon: ListOrdered, group: 'basic' },
      { id: 'toggle', title: 'Toggle list', hint: 'Hide content under a heading.', icon: ChevronRight, group: 'basic' },
      { id: 'quote', title: 'Quote', hint: 'Capture a quote.', icon: TextQuote, group: 'basic' },
      { id: 'callout', title: 'Callout', hint: 'Make writing stand out.', icon: MessageSquare, group: 'basic' },
      { id: 'syllabus', title: 'Syllabus point', hint: 'Highlight one syllabus point.', icon: Lightbulb, group: 'basic' },
      { id: 'divider', title: 'Divider', hint: 'Visually divide blocks.', icon: Minus, group: 'basic' },
      { id: 'table', title: 'Table', hint: 'Add a simple table.', icon: Table, group: 'basic' },
      { id: 'equation', title: 'Equation', hint: 'Write a LaTeX maths or chemistry formula.', icon: Sigma, group: 'basic' },
      { id: 'code', title: 'Code', hint: 'Capture a code snippet.', icon: Code, group: 'media' },
      { id: 'image', title: 'Image', hint: 'Upload an image to the image host.', icon: Image, group: 'media' },
    ];

    const GROUPS: { id: BlockGroup; label: string }[] = [
      { id: 'basic', label: 'Basic blocks' },
      { id: 'media', label: 'Media' },
    ];

    /* -- image uploads ---------------------------------------------------- */

    const IMAGE_HOST = 'https://imgpush.shimpi.dev';
    const IMAGE_MAX_BYTES = 25 * 1024 * 1024;
    let activeUploads = 0;
    let selectedImage: HTMLElement | null = null;
    let imageUrls = new Set<string>();

    const imageInput = document.createElement('input');
    imageInput.type = 'file';
    imageInput.accept = 'image/*';
    imageInput.hidden = true;
    document.body.appendChild(imageInput);

    const pickImage = () =>
      new Promise<File | null>((resolve) => {
        let settled = false;
        const finish = (file: File | null) => {
          if (settled) return;
          settled = true;
          imageInput.value = '';
          window.removeEventListener('focus', onFocus);
          resolve(file);
        };
        const onChange = () => finish(imageInput.files?.[0] ?? null);
        const onFocus = () => {
          window.setTimeout(() => {
            if (!settled) finish(null);
          }, 400);
        };

        imageInput.addEventListener('change', onChange, { once: true });
        imageInput.addEventListener('cancel', () => finish(null), { once: true });
        window.addEventListener('focus', onFocus, { once: true });
        imageInput.click();
      });

    const imageUploadButton = () => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'image-upload-button';
      button.contentEditable = 'false';
      const icon = createElement(Upload);
      icon.setAttribute('width', '15');
      icon.setAttribute('height', '15');
      icon.setAttribute('stroke-width', '1.9');
      icon.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.textContent = 'Upload image';
      button.append(icon, label);
      return button;
    };

    const makeUploadBlock = () => {
      const block = document.createElement('div');
      block.className = 'image-block is-upload';
      block.dataset.align = 'center';
      block.dataset.upload = 'true';
      block.contentEditable = 'true';
      block.appendChild(imageUploadButton());
      return block;
    };

    const ensureUploadButton = (block: HTMLElement, error = '') => {
      block.classList.add('is-upload');
      block.classList.remove('is-image-selected', 'is-uploading');
      block.dataset.upload = 'true';
      block.replaceChildren(imageUploadButton());
      if (error) {
        const button = block.querySelector<HTMLButtonElement>('.image-upload-button');
        if (button) {
          button.classList.add('is-error');
          button.querySelector('span')!.textContent = error;
        }
      }
    };

    const imageFrame = (block: HTMLElement) => {
      const image = block.querySelector<HTMLImageElement>('img');
      if (!image) return null;
      let frame = block.querySelector<HTMLElement>('.image-frame');
      if (!frame) {
        frame = document.createElement('div');
        frame.className = 'image-frame';
        image.before(frame);
        frame.appendChild(image);
      }
      return frame;
    };

    const startImageResize = (event: PointerEvent) => {
      const handle = event.currentTarget as HTMLElement;
      const block = handle.closest<HTMLElement>('.image-block');
      const image = block?.querySelector<HTMLImageElement>('img');
      if (!block || !image || !isEditing()) return;

      event.preventDefault();
      event.stopPropagation();
      selectImage(block);

      const rect = image.getBoundingClientRect();
      const center = rect.left + rect.width / 2;
      const maxWidth = Math.max(80, bodyEl.clientWidth);

      const move = (moveEvent: PointerEvent) => {
        const width = Math.max(80, Math.min(maxWidth, Math.abs(moveEvent.clientX - center) * 2));
        image.setAttribute('width', String(Math.round(width)));
      };
      const stop = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', stop);
        window.removeEventListener('pointercancel', stop);
        schedule();
        updateBubble();
      };

      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', stop, { once: true });
      window.addEventListener('pointercancel', stop, { once: true });
    };

    const addResizeHandles = (block: HTMLElement) => {
      const frame = imageFrame(block);
      if (!frame) return;
      frame.querySelectorAll('.image-resize-handles').forEach((handle) => handle.remove());

      const handles = document.createElement('div');
      handles.className = 'image-resize-handles';
      handles.contentEditable = 'false';
      for (const corner of ['nw', 'ne', 'sw', 'se']) {
        const handle = document.createElement('button');
        handle.type = 'button';
        handle.className = 'image-resize-handle';
        handle.dataset.corner = corner;
        handle.setAttribute('aria-label', `Resize image from the ${corner} corner`);
        handle.addEventListener('pointerdown', startImageResize);
        handles.appendChild(handle);
      }
      frame.appendChild(handles);
    };

    const decorateImageBlock = (block: HTMLElement) => {
      block.classList.add('image-block');
      block.classList.remove('is-upload', 'is-uploading');
      block.dataset.upload = 'false';
      if (!block.dataset.align) block.dataset.align = 'center';
      const image = block.querySelector<HTMLImageElement>('img');
      if (!image) {
        ensureUploadButton(block);
        return;
      }
      image.draggable = false;
      addResizeHandles(block);
    };

    const upgradeImages = () => {
      for (const image of Array.from(bodyEl.querySelectorAll<HTMLImageElement>('img'))) {
        const existing = image.closest<HTMLElement>('.image-block');
        if (existing) {
          decorateImageBlock(existing);
          continue;
        }

        const parent = image.parentElement;
        if (!parent) continue;
        if (parent === bodyEl || (parent.tagName === 'P' && parent.children.length === 1 && !(parent.textContent ?? '').trim())) {
          const block = document.createElement('div');
          block.className = 'image-block';
          block.dataset.align = 'center';
          if (parent === bodyEl) {
            image.before(block);
            block.appendChild(image);
          } else {
            parent.replaceWith(block);
            block.appendChild(image);
          }
          decorateImageBlock(block);
        }
      }
    };

    const collectImageUrls = () =>
      new Set(
        Array.from(bodyEl.querySelectorAll<HTMLImageElement>('img'))
          .map((image) => image.src)
          .filter((src) => src.startsWith(`${IMAGE_HOST}/`)),
      );

    const syncImageBaseline = () => {
      imageUrls = collectImageUrls();
    };

    const selectImage = (block: HTMLElement) => {
      if (!isEditing()) return;
      if (selectedImage && selectedImage !== block) selectedImage.classList.remove('is-image-selected');
      selectedImage = block;
      block.classList.add('is-image-selected');
      bodyEl.focus({ preventScroll: true });
      updateBubble();
    };

    const clearImageSelection = () => {
      if (selectedImage) selectedImage.classList.remove('is-image-selected');
      selectedImage = null;
      updateBubble();
    };

    const setImageAlign = (align: string) => {
      if (!selectedImage || !isEditing()) return;
      selectedImage.dataset.align = align;
      schedule();
      updateBubble();
    };

    const deleteImageFromHost = async (url: string) => {
      if (!url.startsWith(`${IMAGE_HOST}/`)) return;
      try {
        await fetch('/api/images/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
          keepalive: true,
        });
      } catch {
        // The note is already saved; a failed cleanup must not undo the edit.
      }
    };

    const removeImage = (block: HTMLElement) => {
      const image = block.querySelector<HTMLImageElement>('img');
      if (image) imageUrls.add(image.src);
      selectedImage = null;
      ensureUploadButton(block);
      block.tabIndex = -1;
      block.focus({ preventScroll: true });

      // A contenteditable=false button is not a caret target. Put a real text
      // node after it so the next Backspace is handled by this block, not by
      // the paragraph below it.
      const caret = document.createTextNode('\u200b');
      block.appendChild(caret);
      const range = document.createRange();
      range.setStart(caret, 1);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      block.scrollIntoView({ block: 'nearest' });

      schedule();
      updateBubble();
    };

    const removeBlock = (block: HTMLElement) => {
      if (block.classList.contains('image-block') && block.querySelector('img')) {
        removeImage(block);
        return;
      }
      block.remove();
      if (!bodyEl.children.length) {
        const paragraph = emptyParagraph();
        bodyEl.appendChild(paragraph);
        placeCaret(paragraph);
      }
      syncPlaceholders();
      if (selectedImage === block) selectedImage = null;
      hideHandle();
      schedule();
      updateBubble();
    };

    const uploadImage = async (block: HTMLElement) => {
      if (!block.isConnected || !isEditing()) return;
      activeUploads += 1;
      block.classList.add('is-uploading');
      const button = block.querySelector<HTMLButtonElement>('.image-upload-button');
      if (button) {
        button.disabled = true;
        button.querySelector('span')!.textContent = 'Uploading…';
      }
      let inserted = false;

      try {
        const file = await pickImage();
        if (!block.isConnected) return;
        if (!file) {
          ensureUploadButton(block);
          return;
        }

        if (file.size > IMAGE_MAX_BYTES) {
          ensureUploadButton(block, 'That image is larger than 25 MB.');
          return;
        }

        const form = new FormData();
        form.append('file', file);
        const response = await fetch(`${IMAGE_HOST}/`, { method: 'POST', body: form });
        const result = (await response.json().catch(() => ({}))) as { filename?: string };
        if (!response.ok || !result.filename) throw new Error('The image server did not accept the file.');

        if (!block.isConnected) return;
        const image = document.createElement('img');
        image.src = `${IMAGE_HOST}/${result.filename}`;
        image.alt = file.name.replace(/\.[^.]+$/, '') || 'Image';
        block.replaceChildren(image);
        decorateImageBlock(block);
        imageUrls.add(image.src);
        inserted = true;
        selectImage(block);
        schedule();
      } catch (error) {
        ensureUploadButton(block, error instanceof Error ? error.message : 'Upload failed. Try again.');
      } finally {
        activeUploads -= 1;
        if (inserted && !isEditing()) {
          dirty = true;
          void save();
        }
      }
    };

    bodyEl.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const upload = target.closest<HTMLButtonElement>('.image-upload-button');
      if (upload) {
        event.preventDefault();
        const block = upload.closest<HTMLElement>('.image-block');
        if (block) void uploadImage(block);
        return;
      }

      const image = target.closest<HTMLImageElement>('img');
      const block = image?.closest<HTMLElement>('.image-block');
      if (block) {
        event.preventDefault();
        selectImage(block);
        return;
      }

      if (!target.closest('.image-block')) clearImageSelection();
    });

    const menu = document.createElement('div');
    menu.className = 'slash-menu';
    menu.id = 'slash-menu';
    menu.hidden = true;
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', 'Blocks');

    bodyEl.setAttribute('aria-controls', menu.id);
    bodyEl.setAttribute('aria-expanded', 'false');
    bodyEl.setAttribute('aria-haspopup', 'listbox');

    const menuEmpty = document.createElement('p');
    menuEmpty.className = 'slash-empty';
    menuEmpty.textContent = 'No blocks match';
    menuEmpty.hidden = true;

    const menuSections = document.createElement('div');
    menuSections.className = 'slash-sections';

    for (const group of GROUPS) {
      const section = document.createElement('div');
      section.className = 'slash-section';
      section.dataset.group = group.id;

      const label = document.createElement('p');
      label.className = 'slash-group';
      label.textContent = group.label;

      const list = document.createElement('div');
      list.className = 'slash-items';

      for (const block of BLOCKS.filter((entry) => entry.group === group.id)) {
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
        list.appendChild(item);
      }

      section.append(label, list);
      menuSections.appendChild(section);
    }

    menu.append(menuSections, menuEmpty);
    document.body.appendChild(menu);

    let slashOpen = false;
    let slashPending = false;
    let slashAnchor: { block: HTMLElement; start: number } | null = null;
    let slashIndex = 0;

    const items = () => Array.from(menu.querySelectorAll<HTMLButtonElement>('.slash-item'));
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

      // Drop a group heading when every block in it is filtered out.
      menu.querySelectorAll<HTMLElement>('.slash-section').forEach((section) => {
        section.hidden = !Array.from(section.querySelectorAll<HTMLElement>('.slash-item')).some((item) => !item.hidden);
      });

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

    // A slash command must survive text inserted at the same point. A node and
    // offset pair can point past a new text node, so remember the character
    // offset in the block and find that place again on every update.
    const positionAtTextOffset = (block: HTMLElement, offset: number): { node: Node; offset: number } => {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      let remaining = Math.max(0, offset);
      let last: Text | null = null;

      while (walker.nextNode()) {
        const text = walker.currentNode as Text;
        const length = (text.textContent ?? '').length;
        if (remaining <= length) return { node: text, offset: remaining };
        remaining -= length;
        last = text;
      }

      if (last) return { node: last, offset: last.length };
      return { node: block, offset: 0 };
    };

    const commandText = (anchor: { block: HTMLElement; start: number }, caret: Range): string | null => {
      if (!anchor.block.isConnected || !bodyEl.contains(anchor.block)) return null;
      if (blockOf(caret.startContainer) !== anchor.block) return null;

      try {
        const start = positionAtTextOffset(anchor.block, anchor.start);
        const range = document.createRange();
        range.setStart(start.node, start.offset);
        range.setEnd(caret.startContainer, caret.startOffset);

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

      if (caret && anchor?.block.isConnected && blockOf(caret.startContainer) === anchor.block) {
        try {
          const start = positionAtTextOffset(anchor.block, anchor.start);
          const range = document.createRange();
          range.setStart(start.node, start.offset);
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
      const listItem = current?.closest<HTMLElement>('li') ?? null;
      const inListItem = Boolean(listItem && bodyEl.contains(listItem));
      const textBefore = (current?.textContent ?? '').trim();

      if (!anchor.block.isConnected || !current || blockOf(caret.startContainer) !== anchor.block) {
        closeSlash();
        return;
      }

      let command = '';
      try {
        const start = positionAtTextOffset(anchor.block, anchor.start);
        const remove = document.createRange();
        remove.setStart(start.node, start.offset);
        remove.setEnd(caret.startContainer, caret.startOffset);
        command = remove.toString();
        remove.deleteContents();
      } catch {
        closeSlash();
        return;
      }

      let onlyCommand = textBefore === command.trim();
      let target: HTMLElement | null = onlyCommand ? current : topLevel(current);

      if (onlyCommand && current) current.textContent = '';

      // Find the block that sits directly in the list item. A slash command
      // can be inside a paragraph, quote or callout that the item holds.
      let itemBlock: HTMLElement | null = null;
      if (inListItem && listItem) {
        itemBlock = current;
        while (itemBlock && itemBlock.parentElement !== listItem) itemBlock = itemBlock.parentElement;
        if (itemBlock?.parentElement !== listItem) itemBlock = null;
      }

      // A list item can hold any block (an image, quote, callout, table and so
      // on), so keep the new block inside that item. Lifting it out would
      // break the dot point the person typed it in.
      if (inListItem) target = null;

      const nodes: HTMLElement[] = [];
      let caretTarget: HTMLElement | null = null;
      let caretAtStart = false;
      let pendingMath: HTMLElement | null = null;

      switch (id) {
        case 'text':
          caretTarget = document.createElement('p');
          nodes.push(caretTarget);
          break;
        case 'h1':
        case 'h2':
        case 'h3': {
          const heading = document.createElement(id);
          heading.dataset.placeholder = id === 'h1' ? 'Heading 1' : id === 'h2' ? 'Heading 2' : 'Heading 3';
          caretTarget = heading;
          nodes.push(heading);
          break;
        }
        case 'todo': {
          const list = document.createElement('ul');
          const item = document.createElement('li');
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          item.append(checkbox, document.createTextNode(' '));
          list.appendChild(item);
          caretTarget = item;
          nodes.push(list);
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
        case 'toggle': {
          const details = document.createElement('details');
          details.open = true;
          const summary = document.createElement('summary');
          summary.dataset.placeholder = 'Toggle';
          const paragraph = emptyParagraph();
          details.append(summary, paragraph);
          caretTarget = summary;
          nodes.push(details);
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
        case 'callout': {
          const callout = document.createElement('div');
          callout.className = 'callout';
          const paragraph = emptyParagraph();
          paragraph.dataset.placeholder = 'Write something…';
          callout.appendChild(paragraph);
          caretTarget = paragraph;
          nodes.push(callout);
          break;
        }
        case 'syllabus': {
          const point = document.createElement('div');
          point.className = 'syllabus-point';
          const paragraph = emptyParagraph();
          paragraph.dataset.placeholder = 'Write a syllabus point…';
          point.appendChild(paragraph);
          // Keep an empty paragraph below the block so there is always a place
          // to type outside it without using the keyboard inside the block.
          const after = roomParagraph();
          caretTarget = paragraph;
          nodes.push(point, after);
          break;
        }
        case 'table': {
          const table = document.createElement('table');
          const head = document.createElement('thead');
          const headRow = document.createElement('tr');
          for (const label of ['Column 1', 'Column 2']) {
            const cell = document.createElement('th');
            cell.dataset.placeholder = label;
            // A line box keeps the header the same height as the body row,
            // instead of collapsing to the absolute placeholder alone.
            cell.appendChild(document.createElement('br'));
            headRow.appendChild(cell);
          }
          head.appendChild(headRow);

          const body = document.createElement('tbody');
          const bodyRow = document.createElement('tr');
          for (let cell = 0; cell < 2; cell += 1) {
            const td = document.createElement('td');
            td.appendChild(document.createElement('br'));
            bodyRow.appendChild(td);
          }
          body.appendChild(bodyRow);

          table.append(head, body);
          caretTarget = headRow.firstElementChild as HTMLElement;
          const tableScroll = document.createElement('div');
          tableScroll.className = 'table-scroll';
          tableScroll.appendChild(table);
          nodes.push(tableScroll, roomParagraph());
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
        case 'image': {
          const after = roomParagraph();
          nodes.push(makeUploadBlock(), after);
          caretTarget = after;
          break;
        }
        case 'equation': {
          const equation = document.createElement('div');
          equation.className = 'math-block';
          equation.dataset.tex = '';
          equation.setAttribute('contenteditable', 'false');
          const after = roomParagraph();
          nodes.push(equation, after);
          caretTarget = after;
          pendingMath = equation;
          break;
        }
        case 'divider': {
          const hr = document.createElement('hr');
          const paragraph = roomParagraph();
          nodes.push(hr, paragraph);
          caretTarget = paragraph;
          break;
        }
      }

      if (listItem) {
        if (onlyCommand) {
          if (itemBlock && itemBlock !== listItem) itemBlock.remove();
          listItem.append(...nodes);
        } else if (itemBlock && itemBlock !== listItem) {
          itemBlock.after(...nodes);
        } else {
          listItem.append(...nodes);
        }
      } else if (target) {
        if (onlyCommand) target.replaceWith(...nodes);
        else target.after(...nodes);
      } else {
        bodyEl.append(...nodes);
      }

      syncPlaceholders();
      if (caretTarget) placeCaret(caretTarget, caretAtStart);
      // A new box or table gets its empty line below straight away, so the
      // placeholder outside it shows without waiting for the next selection
      // change.
      ensureRoomAfterBox();
      ensureRoomAfterTable();

      closeSlash();
      if (id !== 'image') schedule();
      if (pendingMath) openMathDialog(pendingMath, { isNew: true, display: true });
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

    /* -- block handles and drag-to-reorder -------------------------------- */

    const blockTools = document.createElement('div');
    blockTools.className = 'block-tools';
    blockTools.hidden = true;
    blockTools.setAttribute('role', 'toolbar');
    blockTools.setAttribute('aria-label', 'Block actions');

    const blockHandle = document.createElement('button');
    blockHandle.type = 'button';
    blockHandle.className = 'block-handle';
    blockHandle.setAttribute('aria-label', 'Drag block');
    blockHandle.title = 'Drag block';

    const grip = createElement(GripVertical);
    grip.setAttribute('width', '15');
    grip.setAttribute('height', '15');
    grip.setAttribute('stroke-width', '2');
    grip.setAttribute('aria-hidden', 'true');
    blockHandle.appendChild(grip);

    const blockDelete = document.createElement('button');
    blockDelete.type = 'button';
    blockDelete.className = 'block-delete';
    blockDelete.setAttribute('aria-label', 'Delete block');
    blockDelete.title = 'Delete block';
    const trash = createElement(Trash2);
    trash.setAttribute('width', '14');
    trash.setAttribute('height', '14');
    trash.setAttribute('stroke-width', '1.9');
    trash.setAttribute('aria-hidden', 'true');
    blockDelete.appendChild(trash);

    blockTools.append(blockHandle, blockDelete);
    document.body.appendChild(blockTools);

    let handleBlock: HTMLElement | null = null;
    let draggedBlock: HTMLElement | null = null;
    let dragPlaceholder: HTMLElement | null = null;
    let dragPointerId: number | null = null;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragSavedStyle: Record<string, string> | null = null;
    const reorderAnimations = new Map<HTMLElement, Animation>();

    const positionHandle = () => {
      if (!handleBlock || !handleBlock.isConnected) {
        hideHandle();
        return;
      }

      const rect = handleBlock.getBoundingClientRect();
      if (!draggedBlock && (rect.bottom < 0 || rect.top > window.innerHeight)) {
        blockTools.hidden = true;
        return;
      }

      const width = blockTools.offsetWidth || 54;
      blockTools.style.left = `${Math.max(4, rect.left - width - 8)}px`;
      blockTools.style.top = `${Math.max(4, rect.top + 1)}px`;
      blockTools.hidden = false;
    };

    const showHandle = (block: HTMLElement | null) => {
      if (!isEditing() || !block) {
        hideHandle();
        return;
      }
      handleBlock = block;
      positionHandle();
    };

    const hideHandle = () => {
      if (draggedBlock) return;
      handleBlock = null;
      blockTools.hidden = true;
    };

    const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const cancelReorderAnimations = () => {
      for (const animation of reorderAnimations.values()) animation.cancel();
      reorderAnimations.clear();
    };

    const animateReorder = (before: Map<HTMLElement, DOMRect>) => {
      if (prefersReducedMotion()) return;
      window.requestAnimationFrame(() => {
        for (const child of Array.from(bodyEl.children) as HTMLElement[]) {
          const old = before.get(child);
          if (!old) continue;
          const next = child.getBoundingClientRect();
          const delta = old.top - next.top;
          if (Math.abs(delta) < 1) continue;

          reorderAnimations.get(child)?.cancel();
          const animation = child.animate(
            [{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }],
            { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          );
          reorderAnimations.set(child, animation);
          animation.onfinish = () => {
            if (reorderAnimations.get(child) === animation) reorderAnimations.delete(child);
          };
        }
      });
    };

    const capturePositions = () => {
      const rects = new Map<HTMLElement, DOMRect>();
      for (const child of Array.from(bodyEl.children) as HTMLElement[]) {
        if (child === draggedBlock || child === dragPlaceholder) continue;
        rects.set(child, child.getBoundingClientRect());
      }
      return rects;
    };

    const movePlaceholder = (clientY: number) => {
      if (!dragPlaceholder?.isConnected) return;

      const siblings = (Array.from(bodyEl.children) as HTMLElement[]).filter(
        (child) => child !== draggedBlock && child !== dragPlaceholder,
      );
      let before: HTMLElement | null = null;
      for (const child of siblings) {
        const rect = child.getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
          before = child;
          break;
        }
      }

      const alreadyThere = before
        ? dragPlaceholder.nextElementSibling === before
        : dragPlaceholder.nextElementSibling === null;
      if (alreadyThere) return;

      cancelReorderAnimations();
      const beforeRects = capturePositions();
      if (before) bodyEl.insertBefore(dragPlaceholder, before);
      else bodyEl.appendChild(dragPlaceholder);
      animateReorder(beforeRects);
    };

    const startPointerDrag = (event: PointerEvent) => {
      if (!isEditing() || !handleBlock || draggedBlock || event.button !== 0) return;

      const block = handleBlock;
      const rect = block.getBoundingClientRect();
      if (rect.height < 1) return;

      event.preventDefault();
      event.stopPropagation();

      const computed = window.getComputedStyle(block);
      dragSavedStyle = {
        position: block.style.position,
        left: block.style.left,
        top: block.style.top,
        width: block.style.width,
        margin: block.style.margin,
        transform: block.style.transform,
        zIndex: block.style.zIndex,
        pointerEvents: block.style.pointerEvents,
        boxSizing: block.style.boxSizing,
      };
      dragPointerId = event.pointerId;
      dragStartX = event.clientX;
      dragStartY = event.clientY;
      draggedBlock = block;
      blockDragActive = true;

      dragPlaceholder = document.createElement('div');
      dragPlaceholder.className = 'block-placeholder';
      dragPlaceholder.setAttribute('aria-hidden', 'true');
      dragPlaceholder.contentEditable = 'false';
      dragPlaceholder.style.height = `${rect.height}px`;
      dragPlaceholder.style.margin = `${parseFloat(computed.marginTop) || 0}px 0 ${parseFloat(computed.marginBottom) || 0}px`;
      bodyEl.insertBefore(dragPlaceholder, block);

      block.style.position = 'fixed';
      block.style.left = `${rect.left}px`;
      block.style.top = `${rect.top}px`;
      block.style.width = `${rect.width}px`;
      block.style.margin = '0';
      block.style.transform = 'translate(0px, 0px)';
      block.style.zIndex = '70';
      block.style.pointerEvents = 'none';
      block.style.boxSizing = 'border-box';
      block.classList.add('is-dragging');
      blockHandle.classList.add('is-dragging');
      blockTools.hidden = false;
      try {
        blockHandle.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic pointer events (and a few embedded browsers) have no
        // active pointer to capture; the handle still receives the moves.
      }
      positionHandle();
    };

    const movePointerDrag = (event: PointerEvent) => {
      if (!draggedBlock || dragPointerId !== event.pointerId) return;
      event.preventDefault();
      draggedBlock.style.transform = `translate(${event.clientX - dragStartX}px, ${event.clientY - dragStartY}px)`;
      movePlaceholder(event.clientY);
      positionHandle();
    };

    const finishPointerDrag = (event?: PointerEvent) => {
      if (!draggedBlock) return;
      if (event && dragPointerId !== event.pointerId) return;
      event?.preventDefault();

      const block = draggedBlock;
      const fromRect = block.getBoundingClientRect();
      cancelReorderAnimations();
      const beforeRects = capturePositions();

      if (dragPlaceholder?.parentNode) {
        dragPlaceholder.parentNode.insertBefore(block, dragPlaceholder);
        dragPlaceholder.remove();
      }
      dragPlaceholder = null;

      if (dragSavedStyle) {
        block.style.position = dragSavedStyle.position;
        block.style.left = dragSavedStyle.left;
        block.style.top = dragSavedStyle.top;
        block.style.width = dragSavedStyle.width;
        block.style.margin = dragSavedStyle.margin;
        block.style.transform = dragSavedStyle.transform;
        block.style.zIndex = dragSavedStyle.zIndex;
        block.style.pointerEvents = dragSavedStyle.pointerEvents;
        block.style.boxSizing = dragSavedStyle.boxSizing;
        dragSavedStyle = null;
      }

      block.classList.remove('is-dragging');
      blockHandle.classList.remove('is-dragging');
      draggedBlock = null;
      dragPointerId = null;
      blockDragActive = false;
      handleBlock = block;
      animateReorder(beforeRects);

      const toRect = block.getBoundingClientRect();
      if (!prefersReducedMotion()) {
        const deltaX = fromRect.left - toRect.left;
        const deltaY = fromRect.top - toRect.top;
        if (Math.abs(deltaX) > 1 || Math.abs(deltaY) > 1) {
          block.animate(
            [
              { transform: `translate(${deltaX}px, ${deltaY}px)` },
              { transform: 'translate(0px, 0px)' },
            ],
            { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          );
        }
      }

      blockTools.hidden = false;
      positionHandle();
      schedule();
    };

    blockHandle.addEventListener('pointerdown', startPointerDrag);
    blockHandle.addEventListener('pointermove', movePointerDrag);
    blockHandle.addEventListener('pointerup', finishPointerDrag);
    blockHandle.addEventListener('pointercancel', finishPointerDrag);
    blockHandle.addEventListener('lostpointercapture', () => finishPointerDrag());

    // The handle sits in the left gutter, outside the text box. Track the
    // pointer on the whole article so moving from a row to the handle does not
    // make it disappear halfway there.
    document.addEventListener('mousemove', (event) => {
      if (draggedBlock) return;
      if (blockTools.contains(event.target as Node)) {
        if (handleBlock) positionHandle();
        return;
      }
      if (!isEditing()) {
        hideHandle();
        return;
      }

      const articleRect = article.getBoundingClientRect();
      const bodyRect = bodyEl.getBoundingClientRect();
      if (
        event.clientX < articleRect.left - 8 ||
        event.clientX > articleRect.right + 8 ||
        event.clientY < bodyRect.top ||
        event.clientY > bodyRect.bottom
      ) {
        hideHandle();
        return;
      }

      let candidate: HTMLElement | null = null;
      let nearest = Number.POSITIVE_INFINITY;
      for (const child of Array.from(bodyEl.children) as HTMLElement[]) {
        const rect = child.getBoundingClientRect();
        const distance = event.clientY < rect.top ? rect.top - event.clientY : event.clientY > rect.bottom ? event.clientY - rect.bottom : 0;
        if (distance === 0) {
          candidate = child;
          nearest = 0;
          break;
        }
        if (distance < nearest) {
          nearest = distance;
          candidate = child;
        }
      }
      if (nearest > 14) candidate = null;
      showHandle(candidate);
    });

    blockTools.addEventListener('mouseenter', () => {
      if (handleBlock) positionHandle();
    });

    blockDelete.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (handleBlock) removeBlock(handleBlock);
    });


    window.addEventListener('scroll', positionHandle, { passive: true });
    window.addEventListener('resize', positionHandle);

    /* -- typing in the body ----------------------------------------------- */

    bodyEl.addEventListener('keydown', (event) => {
      if (!isEditing()) return;
      // An IME's Enter or "/" belongs to the composition, not the editor.
      if (event.isComposing || event.keyCode === 229) return;

      if (event.key === 'Backspace' || event.key === 'Delete') {
        if (event.key === 'Backspace' && undoListShortcut()) {
          event.preventDefault();
          return;
        }
        if (selectedImage) {
          event.preventDefault();
          removeImage(selectedImage);
          return;
        }
        const activeBlock = topLevelOfNode(window.getSelection()?.anchorNode ?? null);
        if (activeBlock?.classList.contains('image-block') && !activeBlock.querySelector('img')) {
          event.preventDefault();
          removeBlock(activeBlock);
          return;
        }
      }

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
        const block = caret ? blockOf(caret.startContainer) : null;
        if (caret && block && !within(caret.startContainer, 'pre, table')) {
          const before = document.createRange();
          before.selectNodeContents(block);
          before.setEnd(caret.startContainer, caret.startOffset);
          closeSlash();
          slashAnchor = { block, start: before.toString().length };
          slashPending = true;
        }
      }

      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'h') {
        event.preventDefault();
        wrapHighlight();
        return;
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

    bodyEl.addEventListener('input', (event) => {
      if (!event.isComposing) {
        wrapBareText();
        if (event.inputType === 'insertText') tryListShortcut();
      }
      syncPlaceholders();
      if (slashPending) {
        slashPending = false;
        slashOpen = false;
        updateSlash();
      } else if (slashOpen) {
        updateSlash();
      }

      if (handleBlock) positionHandle();
      resetIdleRefresh();
      schedule();
    });

    // Wait for an IME to finish before moving its text into a paragraph.
    bodyEl.addEventListener('compositionend', () => {
      if (!isEditing()) return;
      wrapBareText();
      syncPlaceholders();
      resetIdleRefresh();
      schedule();
    });

    /* -- the bubble that appears over a selection ------------------------- */

    const bubble = article.querySelector<HTMLElement>('[data-format-bar]');
    const highlightButton = bubble?.querySelector<HTMLButtonElement>('[data-command="highlight"]') ?? null;
    let selectedCell: HTMLElement | null = null;

    const cellAtCaret = (): HTMLElement | null => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return null;
      const node = selection.getRangeAt(0).startContainer;
      const element = node instanceof HTMLElement ? node : (node.parentElement ?? null);
      const cell = element?.closest<HTMLElement>('th, td') ?? null;
      return cell && bodyEl.contains(cell) ? cell : null;
    };

    const markInRange = (range: Range): HTMLElement | null => {
      const startElement =
        range.startContainer instanceof HTMLElement
          ? range.startContainer
          : range.startContainer.parentElement;
      const endElement =
        range.endContainer instanceof HTMLElement ? range.endContainer : range.endContainer.parentElement;
      const startMark = startElement?.closest<HTMLElement>('mark') ?? null;
      const endMark = endElement?.closest<HTMLElement>('mark') ?? null;
      return startMark && startMark === endMark ? startMark : null;
    };

    const updateBubble = () => {
      if (!bubble) return;
      if (!isEditing()) {
        bubble.hidden = true;
        return;
      }

      let mode: 'text' | 'image' | 'table' | null = null;
      let rect: DOMRect | null = null;
      let highlighted = false;
      let canHighlight = true;

      if (selectedImage?.isConnected) {
        mode = 'image';
        rect = selectedImage.getBoundingClientRect();
        selectedCell = null;
      } else {
        const cell = cellAtCaret();
        if (cell) {
          mode = 'table';
          selectedCell = cell;
          rect = cell.getBoundingClientRect();
        } else {
          selectedCell = null;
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

          rect = range.getBoundingClientRect();
          mode = 'text';
          highlighted = Boolean(markInRange(range));
          const startElement =
            range.startContainer instanceof HTMLElement
              ? range.startContainer
              : range.startContainer.parentElement;
          const endElement =
            range.endContainer instanceof HTMLElement
              ? range.endContainer
              : range.endContainer.parentElement;
          canHighlight =
            !startElement?.closest('pre, code, rt, rp') && !endElement?.closest('pre, code, rt, rp');
        }
      }

      if (!rect || (rect.width === 0 && rect.height === 0)) {
        bubble.hidden = true;
        return;
      }

      bubble.hidden = false;
      bubble.dataset.mode = mode ?? 'text';
      bubble.querySelectorAll<HTMLElement>('[data-bubble-group]').forEach((group) => {
        group.hidden = group.dataset.bubbleGroup !== mode;
      });
      bubble.querySelectorAll<HTMLButtonElement>('[data-image-align]').forEach((button) => {
        button.classList.toggle('is-active', button.dataset.imageAlign === selectedImage?.dataset.align);
      });
      if (highlightButton) {
        highlightButton.hidden = !canHighlight;
        highlightButton.classList.toggle('is-active', highlighted && canHighlight);
        highlightButton.setAttribute('aria-pressed', String(highlighted && canHighlight));
      }
      const activeColor = selectedCell?.dataset.color ?? 'default';
      bubble.querySelectorAll<HTMLButtonElement>('[data-cell-color]').forEach((button) => {
        button.classList.toggle('is-active', button.dataset.cellColor === activeColor);
      });

      const width = bubble.offsetWidth || 132;
      const height = bubble.offsetHeight || 34;
      const left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8));
      let top = rect.top - height - 8;
      if (top < 8) top = rect.bottom + 8;
      top = Math.max(8, Math.min(top, window.innerHeight - height - 8));

      bubble.style.left = `${left}px`;
      bubble.style.top = `${top}px`;
    };

    const applyCellColor = (color: string) => {
      const cell = selectedCell ?? cellAtCaret();
      if (!cell || !isEditing()) return;
      if (color === 'default') delete cell.dataset.color;
      else cell.dataset.color = color;
      selectedCell = cell;
      schedule();
      updateBubble();
    };

    // A cell can cover more than one column, so the width of a row and the
    // position of a column are counted in visual columns, not in cells.
    const cellWidth = (cell: HTMLTableCellElement) => Math.max(1, cell.colSpan || 1);
    const rowWidth = (row: HTMLTableRowElement) =>
      Array.from(row.cells).reduce((total, cell) => total + cellWidth(cell), 0);

    // The table bubble adds a row below the current one (a header row adds to
    // the top of the body) and a column to the right of the current cell.
    const addTableRow = () => {
      const cell = selectedCell ?? cellAtCaret();
      const row = cell?.closest('tr') ?? null;
      const table = cell?.closest('table') ?? null;
      if (!cell || !row || !table || !isEditing()) return;

      const nextRow = document.createElement('tr');
      for (let index = 0; index < Math.max(1, rowWidth(row)); index += 1) {
        const nextCell = document.createElement('td');
        nextCell.appendChild(document.createElement('br'));
        nextRow.appendChild(nextCell);
      }

      if (row.parentElement?.tagName === 'THEAD') {
        const body = table.tBodies[0] ?? table.createTBody();
        body.prepend(nextRow);
      } else {
        row.after(nextRow);
      }

      const column = (cell as HTMLTableCellElement).cellIndex;
      selectedCell = nextRow.cells[Math.min(column, nextRow.cells.length - 1)] ?? null;
      if (selectedCell) placeCaret(selectedCell);
      bodyEl.focus();
      schedule();
      updateBubble();
    };

    const addTableColumn = () => {
      const cell = selectedCell ?? cellAtCaret();
      const table = cell?.closest('table') ?? null;
      const currentRow = cell?.closest('tr') ?? null;
      if (!cell || !table || !currentRow || !isEditing()) return;

      // The new column goes after the current cell, measured in visual columns,
      // so a merged cell cannot push it to the wrong side of the table.
      let before = 0;
      for (const item of Array.from(currentRow.cells)) {
        if (item === cell) break;
        before += cellWidth(item);
      }
      const target = before + cellWidth(cell as HTMLTableCellElement);

      let caretCell: HTMLElement | null = null;
      for (const row of Array.from(table.rows)) {
        const nextCell = document.createElement(
          row.parentElement?.tagName === 'THEAD' ? 'th' : 'td',
        ) as HTMLTableCellElement;
        nextCell.appendChild(document.createElement('br'));

        let offset = 0;
        let placed = false;
        for (const item of Array.from(row.cells)) {
          if (offset >= target) {
            item.before(nextCell);
            placed = true;
            break;
          }
          if (offset + cellWidth(item) > target) {
            // The slot is under a merged cell; keep the new cell after it.
            item.after(nextCell);
            placed = true;
            break;
          }
          offset += cellWidth(item);
        }
        if (!placed) row.appendChild(nextCell);
        if (row === currentRow) caretCell = nextCell;
      }

      selectedCell = caretCell;
      if (selectedCell) placeCaret(selectedCell);
      bodyEl.focus();
      schedule();
      updateBubble();
    };

    // A Markdown table always reads its first row as the header, so deleting a
    // header row promotes the first body row instead of breaking the table.
    const promoteHeaderRow = (table: HTMLTableElement, row: HTMLTableRowElement) => {
      const body = table.tBodies[0] ?? null;
      const promoted = body?.rows[0] ?? null;
      if (!promoted) return null;

      const nextHeader = document.createElement('tr');
      for (const item of Array.from(promoted.cells)) {
        const head = document.createElement('th');
        while (item.firstChild) head.appendChild(item.firstChild);
        if (!head.firstChild) head.appendChild(document.createElement('br'));
        if (item.dataset.color) head.dataset.color = item.dataset.color;
        nextHeader.appendChild(head);
      }

      row.replaceWith(nextHeader);
      promoted.remove();
      return nextHeader;
    };

    // The last row or column takes the table with it. A table inside a list
    // item goes on its own, so the list around it stays.
    const dropTable = (table: HTMLElement) => {
      const block = topLevel(table);
      selectedCell = null;
      if (block && block.parentElement === bodyEl) {
        removeBlock(block);
        return;
      }
      table.remove();
      bodyEl.focus();
      syncPlaceholders();
      schedule();
      updateBubble();
    };

    // Delete table removes the whole table at once and leaves the caret on the
    // line below it, so typing can go on without clicking again.
    const removeTable = () => {
      const cell = selectedCell ?? cellAtCaret();
      const table = cell?.closest('table') ?? null;
      if (!table || !isEditing()) return;

      const block = topLevel(table);
      const next = block?.nextElementSibling ?? null;
      dropTable(table);
      const paragraph = next?.tagName === 'P' ? next : null;
      if (paragraph) placeCaret(paragraph);
    };

    const bodyRowCount = (table: HTMLTableElement) =>
      Array.from(table.rows).filter((row) => row.parentElement?.tagName !== 'THEAD').length;

    const removeTableRow = () => {
      const cell = selectedCell ?? cellAtCaret();
      const row = cell?.closest('tr') ?? null;
      const table = cell?.closest('table') ?? null;
      if (!cell || !row || !table || !isEditing()) return;

      const column = (cell as HTMLTableCellElement).cellIndex;

      if (row.parentElement?.tagName === 'THEAD') {
        const nextHeader = promoteHeaderRow(table as HTMLTableElement, row);
        if (!nextHeader) {
          dropTable(table);
          return;
        }
        selectedCell = nextHeader.cells[Math.min(column, nextHeader.cells.length - 1)] ?? null;
      } else {
        // Stay on the row that moves into the place of the deleted one, so the
        // button can be pressed again without moving the pointer.
        const neighbour =
          row.nextElementSibling ?? row.previousElementSibling ?? row.parentElement?.previousElementSibling;
        row.remove();
        const targetRow = neighbour instanceof HTMLTableRowElement ? neighbour : null;
        selectedCell = targetRow
          ? (targetRow.cells[Math.min(column, targetRow.cells.length - 1)] ?? null)
          : null;

        // Only the header is left: keep the table and let the caret sit in it,
        // because a header row can add a body row again.
        if (!bodyRowCount(table as HTMLTableElement)) {
          const head = table.tHead?.rows[0] ?? null;
          selectedCell = head?.cells[Math.min(column, head.cells.length - 1)] ?? selectedCell;
        }
      }

      if (selectedCell) placeCaret(selectedCell);
      bodyEl.focus();
      syncPlaceholders();
      schedule();
      ensureRoomAfterTable();
      updateBubble();
    };

    const removeTableColumn = () => {
      const cell = selectedCell ?? cellAtCaret();
      const table = cell?.closest('table') ?? null;
      const currentRow = cell?.closest('tr') ?? null;
      if (!cell || !table || !currentRow || !isEditing()) return;

      // The column is found in visual columns, so a merged cell is shrunk
      // rather than removed for a column it only partly covers.
      let before = 0;
      for (const item of Array.from(currentRow.cells)) {
        if (item === cell) break;
        before += cellWidth(item);
      }
      const target = before;

      for (const row of Array.from(table.rows)) {
        let offset = 0;
        for (const item of Array.from(row.cells)) {
          const width = cellWidth(item);
          if (offset <= target && target < offset + width) {
            if (width > 1) item.colSpan = width - 1;
            else item.remove();
            break;
          }
          offset += width;
        }
      }

      const columns = Math.max(0, ...Array.from(table.rows).map((row) => row.cells.length));
      if (columns === 0) {
        dropTable(table);
        return;
      }

      const targetRow = currentRow.isConnected ? currentRow : table.rows[0] ?? null;
      selectedCell = targetRow?.cells[Math.min(target, targetRow.cells.length - 1)] ?? null;

      if (selectedCell) placeCaret(selectedCell);
      bodyEl.focus();
      syncPlaceholders();
      schedule();
      updateBubble();
    };

    const wrapHighlight = () => {
      if (!isEditing()) return;
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;

      const range = selection.getRangeAt(0);
      if (!bodyEl.contains(range.commonAncestorContainer) || slashOpen) return;
      if (!range.toString().trim()) return;

      // Clicking again on a highlighted range removes the mark. If only part
      // of the mark is selected, keep the rest highlighted and split it.
      const existing = markInRange(range);
      if (existing) {
        const before = document.createRange();
        before.selectNodeContents(existing);
        before.setEnd(range.startContainer, range.startOffset);
        const after = document.createRange();
        after.selectNodeContents(existing);
        after.setStart(range.endContainer, range.endOffset);

        const beforePart = before.cloneContents();
        const middlePart = range.cloneContents();
        const afterPart = after.cloneContents();
        const middleLast = middlePart.lastChild;

        const beforeMark = beforePart.childNodes.length ? document.createElement('mark') : null;
        if (beforeMark) beforeMark.append(beforePart);
        const afterMark = afterPart.childNodes.length ? document.createElement('mark') : null;
        if (afterMark) afterMark.append(afterPart);

        const pieces: Node[] = [];
        if (beforeMark) pieces.push(beforeMark);
        pieces.push(middlePart);
        if (afterMark) pieces.push(afterMark);
        existing.replaceWith(...pieces);

        const caretTarget = afterMark ?? middleLast ?? beforeMark;
        if (caretTarget?.isConnected) {
          const after = document.createRange();
          after.setStartAfter(caretTarget);
          after.collapse(true);
          selection.removeAllRanges();
          selection.addRange(after);
        }
        schedule();
        updateBubble();
        return;
      }

      // Wrap each selected text node on its own. A selection can cross a list
      // item, a table cell or a bold word, and a mark must not hold blocks.
      const walker = document.createTreeWalker(bodyEl, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => {
          const text = node as Text;
          if (!text.nodeValue) return NodeFilter.FILTER_REJECT;
          const parent = text.parentElement;
          if (!parent || parent.closest('pre, code, rt, rp, mark, script, style, .image-block')) {
            return NodeFilter.FILTER_REJECT;
          }
          return range.intersectsNode(text) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        },
      });

      const texts: Text[] = [];
      let node: Node | null;
      while ((node = walker.nextNode())) texts.push(node as Text);

      const marks: HTMLElement[] = [];
      for (const text of texts) {
        const piece = document.createRange();
        piece.selectNodeContents(text);
        if (text === range.startContainer) piece.setStart(text, range.startOffset);
        if (text === range.endContainer) piece.setEnd(text, range.endOffset);
        if (piece.collapsed || !piece.toString()) continue;

        const mark = document.createElement('mark');
        mark.appendChild(piece.extractContents());
        piece.insertNode(mark);
        marks.push(mark);
      }

      if (marks.length === 0) return;
      const after = document.createRange();
      after.setStartAfter(marks[marks.length - 1]);
      after.collapse(true);
      selection.removeAllRanges();
      selection.addRange(after);
      schedule();
      updateBubble();
    };

    const wrapCode = () => {
      if (!isEditing()) return;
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

    const rubyPopover = article.querySelector<HTMLElement>('[data-ruby-popover]');
    const rubyInput = article.querySelector<HTMLInputElement>('[data-ruby-input]');
    const rubyApply = article.querySelector<HTMLButtonElement>('[data-ruby-apply]');
    const rubyRemove = article.querySelector<HTMLButtonElement>('[data-ruby-remove]');
    const rubyError = article.querySelector<HTMLElement>('[data-ruby-error]');
    let rubyRange: Range | null = null;
    let rubyTarget: HTMLElement | null = null;

    const rubyAtRange = (range: Range): HTMLElement | null => {
      const startNode = range.startContainer;
      const startElement = startNode instanceof HTMLElement ? startNode : (startNode.parentElement ?? null);
      const endNode = range.endContainer;
      const endElement = endNode instanceof HTMLElement ? endNode : (endNode.parentElement ?? null);
      if (!startElement || !endElement || !bodyEl.contains(startElement)) return null;
      if (startElement.closest('rt, rp, pre, code')) return null;
      const ruby = startElement.closest<HTMLElement>('ruby');
      if (!ruby || !bodyEl.contains(ruby) || !range.intersectsNode(ruby)) return null;
      return endElement.closest('ruby') === ruby ? ruby : null;
    };

    const positionRubyPopup = () => {
      if (!rubyRange || !rubyPopover) return;
      const rect = rubyRange.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      const width = rubyPopover.offsetWidth || 248;
      const height = rubyPopover.offsetHeight || 112;
      const left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8));
      let top = rect.bottom + 8;
      if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 8);
      rubyPopover.style.left = `${left}px`;
      rubyPopover.style.top = `${top}px`;
    };

    const focusBodyAt = (range: Range) => {
      bodyEl.focus({ preventScroll: true });
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    };

    const closeRubyPopover = (restoreSelection = false) => {
      if (!rubyPopover) return;
      rubyPopover.hidden = true;
      if (rubyError) rubyError.textContent = '';
      if (restoreSelection && rubyRange) {
        focusBodyAt(rubyRange);
      }
      rubyRange = null;
      rubyTarget = null;
    };

    const showRubyError = (message: string) => {
      if (rubyError) rubyError.textContent = message;
    };

    const openRubyPopover = () => {
      if (!rubyPopover || !rubyInput || !rubyApply || !rubyRemove) return;
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;

      const range = selection.getRangeAt(0);
      if (!bodyEl.contains(range.commonAncestorContainer) || slashOpen || !range.toString().trim()) return;
      const node = range.startContainer;
      const element = node instanceof HTMLElement ? node : (node.parentElement ?? null);
      if (element?.closest('pre, code')) {
        setStatus('Ruby readings work on normal text, not code.', 'error');
        return;
      }
      if (element?.closest('rt, rp')) {
        setStatus('Select the base text to change its reading.', 'error');
        return;
      }

      const startRuby = element?.closest('ruby') ?? null;
      rubyTarget = rubyAtRange(range);
      if (startRuby && !rubyTarget) {
        setStatus('Select the whole base text to change its reading.', 'error');
        return;
      }

      rubyRange = range.cloneRange();
      rubyInput.value = rubyTarget?.querySelector('rt')?.textContent?.trim() ?? '';
      rubyRemove.hidden = !rubyTarget;
      if (rubyError) rubyError.textContent = '';
      rubyApply.disabled = !rubyInput.value.trim();
      rubyPopover.hidden = false;
      positionRubyPopup();
      rubyInput.focus({ preventScroll: true });
      rubyInput.select();
    };

    const applyRuby = () => {
      if (!isEditing() || !rubyRange || !rubyInput) return;
      if (!rubyRange.startContainer.isConnected || !bodyEl.contains(rubyRange.commonAncestorContainer)) {
        closeRubyPopover();
        return;
      }
      const reading = rubyInput.value.trim();
      if (!reading) {
        showRubyError('Enter a reading first.');
        rubyInput.focus();
        return;
      }

      if (rubyTarget?.isConnected) {
        let rt = rubyTarget.querySelector<HTMLElement>('rt');
        if (!rt) {
          rt = document.createElement('rt');
          rubyTarget.appendChild(rt);
        }
        rt.textContent = reading;
        rt.setAttribute('contenteditable', 'false');
        const after = document.createRange();
        after.setStartAfter(rubyTarget);
        after.collapse(true);
        focusBodyAt(after);
      } else {
        const base = rubyRange.cloneContents();
        if (base.querySelector('p, div, li, ul, ol, table, pre, blockquote, h1, h2, h3, h4, h5, h6, hr, br, img, ruby, rt')) {
          showRubyError('Select text inside one paragraph, without another reading.');
          return;
        }

        const ruby = document.createElement('ruby');
        ruby.appendChild(rubyRange.extractContents());
        const rt = document.createElement('rt');
        rt.textContent = reading;
        rt.setAttribute('contenteditable', 'false');
        ruby.appendChild(rt);
        rubyRange.insertNode(ruby);

        const after = document.createRange();
        after.setStartAfter(ruby);
        after.collapse(true);
        focusBodyAt(after);
        sealRuby();
      }

      closeRubyPopover();
      schedule();
      updateBubble();
    };

    const removeRuby = () => {
      if (!isEditing() || !rubyTarget?.isConnected) return;
      const ruby = rubyTarget;
      const parent = ruby.parentNode ?? bodyEl;
      const base = Array.from(ruby.childNodes).filter(
        (node) => node.nodeName !== 'RT' && node.nodeName !== 'RP',
      );
      const last = base[base.length - 1] ?? null;
      ruby.replaceWith(...base);
      const after = document.createRange();
      if (last?.isConnected) after.setStartAfter(last);
      else {
        after.selectNodeContents(parent);
        after.collapse(false);
      }
      after.collapse(true);
      focusBodyAt(after);
      closeRubyPopover();
      schedule();
      updateBubble();
    };

    rubyInput?.addEventListener('input', () => {
      if (rubyApply) rubyApply.disabled = !rubyInput.value.trim();
      if (rubyError) rubyError.textContent = '';
    });

    rubyInput?.addEventListener('keydown', (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        applyRuby();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRubyPopover(true);
      }
    });

    rubyApply?.addEventListener('click', applyRuby);
    rubyRemove?.addEventListener('click', removeRuby);

    document.addEventListener('mousedown', (event) => {
      if (!rubyPopover || rubyPopover.hidden) return;
      const target = event.target as Node;
      if (rubyPopover.contains(target) || bubble?.contains(target)) return;
      closeRubyPopover();
    });

    window.addEventListener('scroll', () => {
      if (rubyPopover && !rubyPopover.hidden) positionRubyPopup();
    }, { passive: true });
    window.addEventListener('resize', positionRubyPopup);

    /* -- equations --------------------------------------------------------- */

    const mathPopover = article.querySelector<HTMLElement>('[data-math-popover]');
    const mathInput = article.querySelector<HTMLTextAreaElement>('[data-math-input]');
    const mathApply = article.querySelector<HTMLButtonElement>('[data-math-apply]');
    const mathCancel = article.querySelector<HTMLButtonElement>('[data-math-cancel]');
    const mathRemove = article.querySelector<HTMLButtonElement>('[data-math-remove]');
    const mathPreview = article.querySelector<HTMLElement>('[data-math-preview]');
    const mathError = article.querySelector<HTMLElement>('[data-math-error]');
    let mathTarget: HTMLElement | null = null;
    let mathRange: Range | null = null;
    let mathAnchor: DOMRect | null = null;
    let mathIsNew = false;
    let mathDisplay = false;

    const positionMathDialog = () => {
      if (!mathPopover) return;
      const rect = mathTarget?.isConnected ? mathTarget.getBoundingClientRect() : mathAnchor;
      if (!rect) return;

      const width = mathPopover.offsetWidth || 320;
      const height = mathPopover.offsetHeight || 200;
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      let top = rect.bottom + 8;
      if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 8);
      mathPopover.style.left = `${left}px`;
      mathPopover.style.top = `${top}px`;
    };

    const pushMathPreview = () => {
      if (!mathInput || !mathPreview) return;
      renderMathPreview(mathPreview, mathInput.value, mathDisplay);
    };

    const openMathDialog = (
      target: HTMLElement | null,
      options: { range?: Range; tex?: string; isNew?: boolean; display?: boolean } = {},
    ) => {
      if (!mathPopover || !mathInput || !mathApply || !mathRemove) return;
      mathTarget = target;
      mathRange = options.range?.cloneRange() ?? null;
      mathIsNew = Boolean(options.isNew);
      mathDisplay = options.display ?? Boolean(target?.classList.contains('math-block'));
      const rangeRect = !target && mathRange ? mathRange.getBoundingClientRect() : null;
      mathAnchor = rangeRect && (rangeRect.width > 0 || rangeRect.height > 0) ? rangeRect : null;

      mathInput.value = options.tex ?? (target?.dataset.tex ?? '');
      mathRemove.hidden = !(target?.dataset.tex ?? '').trim();
      if (mathError) mathError.textContent = '';
      mathApply.disabled = !mathInput.value.trim();
      pushMathPreview();
      mathPopover.hidden = false;
      positionMathDialog();
      mathInput.focus({ preventScroll: true });
      mathInput.select();
    };

    const closeMathDialog = (removeEmpty = false) => {
      if (!mathPopover) return;
      if (removeEmpty && mathTarget && mathIsNew && !(mathTarget.dataset.tex ?? '').trim()) {
        mathTarget.remove();
        syncPlaceholders();
      }
      mathPopover.hidden = true;
      if (mathError) mathError.textContent = '';
      mathTarget = null;
      mathRange = null;
      mathAnchor = null;
      mathIsNew = false;
    };

    const applyMath = () => {
      if (!isEditing() || !mathInput) return;
      const tex = mathInput.value.trim();
      if (!tex) {
        if (mathError) mathError.textContent = 'Enter a formula first.';
        mathInput.focus();
        return;
      }

      if (mathTarget?.isConnected) {
        const target = mathTarget;
        target.dataset.tex = tex;
        delete target.dataset.mathReady;
        target.setAttribute('contenteditable', 'false');
        renderMathElement(target);
        const after = document.createRange();
        if (target.tagName === 'DIV' && target.nextSibling) after.setStartBefore(target.nextSibling);
        else after.setStartAfter(target);
        after.collapse(true);
        closeMathDialog();
        focusBodyAt(after);
      } else if (mathRange && mathRange.startContainer.isConnected) {
        const contents = mathRange.cloneContents();
        if (contents.querySelector('p, div, li, ul, ol, table, pre, blockquote, h1, h2, h3, h4, h5, h6, hr, img')) {
          if (mathError) mathError.textContent = 'Select text inside one paragraph.';
          return;
        }

        const span = document.createElement('span');
        span.className = 'math';
        span.dataset.tex = tex;
        span.setAttribute('contenteditable', 'false');
        mathRange.deleteContents();
        mathRange.insertNode(span);
        renderMathElement(span);
        // Keep one space after the formula, so it does not touch the next word
        // or sit before a full stop.
        const next = span.nextSibling;
        const nextText = next?.textContent ?? '';
        const after = document.createRange();
        if (!nextText || !/^[\s.,;:!?)\]}、。，；：！？）]/.test(nextText)) {
          const space = document.createTextNode(' ');
          span.after(space);
          after.setStart(space, 1);
        } else if (/^\s/.test(nextText)) {
          after.setStart(next!, 0);
        } else {
          after.setStartAfter(span);
        }
        after.collapse(true);
        closeMathDialog();
        focusBodyAt(after);
      } else {
        closeMathDialog();
        return;
      }

      syncPlaceholders();
      schedule();
      updateBubble();
    };

    const removeMath = () => {
      if (!isEditing() || !mathTarget?.isConnected) return;
      const target = mathTarget;
      const parent = target.parentElement;
      const next = target.nextSibling;
      target.remove();

      const after = document.createRange();
      if (next?.isConnected) {
        after.setStartBefore(next);
      } else if (parent) {
        after.selectNodeContents(parent);
        after.collapse(false);
      }
      after.collapse(true);
      closeMathDialog();
      if (parent?.isConnected) focusBodyAt(after);
      else bodyEl.focus();
      syncPlaceholders();
      schedule();
      updateBubble();
    };

    const cancelMath = () => {
      const target = mathTarget;
      const range = mathRange;
      const next = target?.nextSibling ?? null;
      closeMathDialog(true);
      if (range && range.startContainer.isConnected) focusBodyAt(range);
      else if (next instanceof HTMLElement) placeCaret(next, true);
      else bodyEl.focus();
    };

    const openMathFromSelection = () => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;

      const range = selection.getRangeAt(0);
      if (!bodyEl.contains(range.commonAncestorContainer) || slashOpen) return;
      const node = range.startContainer;
      const element = node instanceof HTMLElement ? node : (node.parentElement ?? null);
      if (element?.closest('pre, code')) {
        setStatus('Equations work on normal text, not code.', 'error');
        return;
      }
      if (element?.closest('[data-tex]')) {
        setStatus('Press the formula to edit it.', 'error');
        return;
      }

      openMathDialog(null, { range, tex: range.toString().trim() });
    };

    mathInput?.addEventListener('input', () => {
      if (mathApply) mathApply.disabled = !mathInput.value.trim();
      if (mathError) mathError.textContent = '';
      pushMathPreview();
    });

    mathInput?.addEventListener('keydown', (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        applyMath();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelMath();
      }
    });

    mathApply?.addEventListener('click', applyMath);
    mathCancel?.addEventListener('click', cancelMath);
    mathRemove?.addEventListener('click', removeMath);

    document.addEventListener('mousedown', (event) => {
      if (!mathPopover || mathPopover.hidden) return;
      const target = event.target as Node;
      if (mathPopover.contains(target) || bubble?.contains(target)) return;
      closeMathDialog(true);
    });

    window.addEventListener(
      'scroll',
      () => {
        if (mathPopover && !mathPopover.hidden) positionMathDialog();
      },
      { passive: true },
    );
    window.addEventListener('resize', positionMathDialog);

    bodyEl.addEventListener('click', (event) => {
      if (!isEditing()) return;
      const element = (event.target as Element | null)?.closest<HTMLElement>('.math, .math-block');
      if (!element || !bodyEl.contains(element)) return;
      event.preventDefault();
      openMathDialog(element);
    });

    bubble?.addEventListener('mousedown', (event) => event.preventDefault());

    bubble?.querySelectorAll<HTMLButtonElement>('[data-command]').forEach((button) => {
      button.addEventListener('click', () => {
        if (!isEditing()) return;
        const command = button.dataset.command;
        if (command === 'ruby') {
          openRubyPopover();
          return;
        }
        if (command === 'equation') {
          if (rubyPopover && !rubyPopover.hidden) closeRubyPopover();
          openMathFromSelection();
          return;
        }

        if (rubyPopover && !rubyPopover.hidden) closeRubyPopover(true);
        bodyEl.focus();

        if (command === 'bold' || command === 'italic') {
          document.execCommand(command);
        } else if (command === 'highlight') {
          wrapHighlight();
        } else if (command === 'code') {
          wrapCode();
        }

        schedule();
        updateBubble();
      });
    });

    bubble?.querySelectorAll<HTMLButtonElement>('[data-image-align]').forEach((button) => {
      button.addEventListener('click', () => {
        if (button.dataset.imageAlign) setImageAlign(button.dataset.imageAlign);
      });
    });

    bubble?.querySelectorAll<HTMLButtonElement>('[data-cell-color]').forEach((button) => {
      button.addEventListener('click', () => {
        if (button.dataset.cellColor) applyCellColor(button.dataset.cellColor);
      });
    });

    bubble?.querySelectorAll<HTMLButtonElement>('[data-table]').forEach((button) => {
      button.addEventListener('click', () => {
        if (!isEditing()) return;
        if (button.dataset.table === 'row') addTableRow();
        else if (button.dataset.table === 'column') addTableColumn();
        else if (button.dataset.table === 'remove-row') removeTableRow();
        else if (button.dataset.table === 'remove-column') removeTableColumn();
        else if (button.dataset.table === 'delete') removeTable();
      });
    });

    document.addEventListener('mousedown', (event) => {
      if (!selectedImage) return;
      const target = event.target as Node;
      if (bodyEl.contains(target) || bubble?.contains(target) || blockTools.contains(target)) return;
      clearImageSelection();
    });

    document.addEventListener('selectionchange', () => {
      ensureRoomAfterBox();
      ensureRoomAfterTable();
      updateBubble();
    });

    /* -- title and icon --------------------------------------------------- */

    const plainPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text/plain');
      if (text == null) return;
      event.preventDefault();
      document.execCommand('insertText', false, text);
    };

    for (const element of [titleEl, bodyEl]) {
      if (!element) continue;
      element.addEventListener('paste', plainPaste);
      element.addEventListener('blur', flush);
    }

    for (const element of [titleEl]) {
      element?.addEventListener('input', () => {
        syncPlaceholders();
        resetIdleRefresh();
        schedule();
      });
      element?.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') event.preventDefault();
      });
    }

    noteIconInput?.addEventListener('change', schedule);

    // Pressing Done stops editing; save what is pending and put the editing UI
    // away without touching the content.
    article.addEventListener('note:editable', (event) => {
      const editing = Boolean((event as CustomEvent<boolean>).detail);
      if (editing) {
        ensureEditableBody();
        wrapBareText();
        syncPlaceholders();
        sealRuby();
        resetIdleRefresh();
      } else {
        listShortcut = null;
        closeRubyPopover();
        closeMathDialog();
        window.clearTimeout(idleTimer);
        clearEmptySeed();
      }
      bodyEl.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((checkbox) => {
        checkbox.disabled = !editing;
      });
      if (!editing) {
        chip.hidden = true;
        if (bubble) bubble.hidden = true;
        clearImageSelection();
        selectedCell = null;
      }
    });

    window.addEventListener('note:flush', () => {
      chip.hidden = true;
      if (bubble) bubble.hidden = true;
      closeSlash();
      flush();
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

    renderMath(bodyEl);
    upgradeImages();
    syncImageBaseline();

    if (isEditing()) resetIdleRefresh();

    const downloadMarkdown = () => {
      wrapBareText();
      const body = turndown.turndown(bodyEl.innerHTML).trim();
      const title = (titleEl.textContent ?? '').trim() || 'Untitled';
      return `# ${title}\n\n${body}\n`;
    };

    return {
      refresh: (options?: { announce?: boolean }) => refreshFromServer(options),
      downloadMarkdown,
    };
  }

  return {
    refresh: async () => false,
    downloadMarkdown: () => '',
  };
}
