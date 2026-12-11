const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Math is stored as LaTeX delimiters, not as rendered HTML, so a formula can
 * be edited and exported again. KaTeX fills the placeholder in the browser.
 * `\(...\)` is inline math; `\[...\]` and `$$...$$` are display math. A single
 * `$` is not a delimiter, because notes contain prices such as $9.50.
 */
export const mathInlineHtml = (tex) =>
  `<span class="math" data-tex="${escapeHtml(tex)}">${escapeHtml(`\\(${tex}\\)`)}</span>`;

export const mathBlockHtml = (tex) =>
  `<div class="math-block" data-tex="${escapeHtml(tex)}">${escapeHtml(`\\[${tex}\\]`)}</div>`;

export const mathInline = {
  name: 'mathInline',
  level: 'inline',
  start(src) {
    const index = src.indexOf('\\(');
    return index === -1 ? undefined : index;
  },
  tokenizer(src) {
    const match = /^\\\(([\s\S]+?)\\\)/.exec(src);
    if (!match) return undefined;
    return { type: 'mathInline', raw: match[0], text: match[1].trim() };
  },
  renderer(token) {
    return mathInlineHtml(token.text);
  },
};

export const mathBlock = {
  name: 'mathBlock',
  level: 'block',
  start(src) {
    const match = /(?:^|\n)(\\\[|\$\$)/.exec(src);
    return match ? match.index + (match[0].startsWith('\n') ? 1 : 0) : undefined;
  },
  tokenizer(src) {
    let match = /^\\\[([\s\S]+?)\\\][ \t]*(?:\n+|$)/.exec(src);
    if (match) return { type: 'mathBlock', raw: match[0], text: match[1].trim() };
    match = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n+|$)/.exec(src);
    if (match) return { type: 'mathBlock', raw: match[0], text: match[1].trim() };
    return undefined;
  },
  renderer(token) {
    return `${mathBlockHtml(token.text)}\n`;
  },
};

export const mathExtensions = [mathBlock, mathInline];
