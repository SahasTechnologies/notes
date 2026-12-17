import { Marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { mathExtensions } from '../lib/math-markdown.mjs';

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const safeHref = (value) => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, 'https://local.invalid');
    if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) return '';
    return raw;
  } catch {
    return '';
  }
};

const markdown = new Marked({
  gfm: true,
  renderer: {
    // Raw HTML is allowed through to the sanitizer below, which keeps safe
    // formatting such as <kbd> and removes scripts, event handlers and unsafe
    // URLs. Notes are written by anyone, so this boundary is important.
    html({ text }) {
      return text;
    },
    link({ href, title, tokens }) {
      const target = safeHref(href);
      const label = this.parser.parseInline(tokens);
      if (!target) return label;
      const titleAttribute = title ? ` title="${escapeHtml(title)}"` : '';
      return `<a href="${escapeHtml(target)}"${titleAttribute}>${label}</a>`;
    },
    image({ href, title, text }) {
      const source = safeHref(href);
      const alt = escapeHtml(text ?? '');
      if (!source) return alt;
      const titleAttribute = title ? ` title="${escapeHtml(title)}"` : '';
      return `<img src="${escapeHtml(source)}" alt="${alt}"${titleAttribute} />`;
    },
  },
});

markdown.use({ extensions: mathExtensions });

const sanitizeOptions = {
  allowedTags: [
    ...sanitizeHtml.defaults.allowedTags,
    'img',
    'details',
    'summary',
    'input',
    'kbd',
    'sup',
    'sub',
    'mark',
    'ruby',
    'rt',
    'rp',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'rel'],
    // Images must load straight away: the page scrolls inside its own
    // container, where lazy images can stay blank.
    img: ['src', 'alt', 'title', 'width'],
    div: ['class', 'data-icon', 'data-align', 'data-tex'],
    span: ['class', 'data-tex'],
    th: ['data-color'],
    td: ['data-color'],
    summary: ['data-placeholder'],
    details: ['open'],
    code: ['class'],
    pre: ['class'],
    input: ['type', 'checked', 'disabled'],
  },
  allowedClasses: {
    div: ['callout', 'syllabus-point', 'image-block', 'table-scroll', 'math-block'],
    span: ['math'],
    code: ['language-*'],
    pre: ['language-*'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['http', 'https'] },
  allowProtocolRelative: false,
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, rel: 'noopener noreferrer' },
    }),
  },
};

/**
 * A table needs a block wrapper for horizontal scrolling. Without one, a
 * display:block table shrinks its columns to their content and leaves a blank
 * strip on the right at wide widths.
 */
const wrapTables = (html) =>
  String(html ?? '').replace(
    /<table\b[\s\S]*?<\/table>/gi,
    (table) => `<div class="table-scroll">${table}</div>`,
  );

/** Render a note body to safe HTML. */
export function renderMarkdown(body) {
  return sanitizeHtml(wrapTables(markdown.parse(String(body ?? ''))), sanitizeOptions);
}

export { escapeHtml };
