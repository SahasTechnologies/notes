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
      timer = window.setTimeout(() => void save(), 800);
    };

    const flush = () => {
      window.clearTimeout(timer);
      void save();
    };

    const plainPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text/plain');
      if (text == null) return;
      event.preventDefault();
      document.execCommand('insertText', false, text);
    };

    for (const element of [titleEl, descEl, bodyEl]) {
      if (!element) continue;
      element.addEventListener('input', schedule);
      element.addEventListener('paste', plainPaste);
      element.addEventListener('blur', flush);
    }

    for (const element of [titleEl, descEl]) {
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

    const toolbar = article.querySelector<HTMLElement>('[data-format-bar]');
    toolbar?.addEventListener('mousedown', (event) => event.preventDefault());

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

    toolbar?.querySelectorAll<HTMLButtonElement>('[data-command]').forEach((button) => {
      button.addEventListener('click', () => {
        const command = button.dataset.command;
        bodyEl.focus();

        if (command === 'bold' || command === 'italic') {
          document.execCommand(command);
        } else if (command === 'ul') {
          document.execCommand('insertUnorderedList');
        } else if (command === 'h2' || command === 'h3' || command === 'quote') {
          document.execCommand('formatBlock', false, command === 'quote' ? 'blockquote' : command);
        } else if (command === 'code') {
          wrapCode();
        }

        schedule();
      });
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
