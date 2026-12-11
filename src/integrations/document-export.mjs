import { BorderStyle, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, UnderlineType, WidthType } from 'docx';
import { parseDocument } from 'htmlparser2';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { marked } from 'marked';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { mathExtensions } from '../lib/math-markdown.mjs';
import { texToText } from '../lib/math-text.mjs';
import PdfPrinter from 'pdfmake/src/printer.js';
import interBoldData from '../assets/fonts/Inter-Bold.ttf?inline';
import interBoldItalicData from '../assets/fonts/Inter-BoldItalic.ttf?inline';
import interItalicData from '../assets/fonts/Inter-Italic.ttf?inline';
import interRegularData from '../assets/fonts/Inter-Regular.ttf?inline';
import mplusBoldData from '../assets/fonts/MPLUS1p-Bold.ttf?inline';
import mplusRegularData from '../assets/fonts/MPLUS1p-Regular.ttf?inline';
import monoRegularData from '../assets/fonts/NoteMono-Regular.ttf?inline';

export const DOWNLOAD_FORMATS = new Set(['md', 'pdf', 'docx']);

export const contentTypes = {
  md: 'text/markdown; charset=utf-8',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/* -------------------------------------------------------------------------- */
/*                              Markdown to blocks                            */
/* -------------------------------------------------------------------------- */

const INK = '37352F';
const MUTED = '6B6862';
const RULE = 'E5E2DB';
const HEADING_INK = '1F1E1C';
const LINK_INK = '2563A8';
const HIGHLIGHT = 'FBEFC0';
const CODE_FILL = 'F7F6F3';
const TABLE_HEAD_FILL = 'F2F1EE';

const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'dt', 'dd',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5',
  'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
]);

marked.use({ extensions: mathExtensions });

const tagOf = (node) => (node?.type === 'tag' ? node.name : '');
const isTag = (node, ...names) => node?.type === 'tag' && names.includes(node.name);
const collapse = (text) => String(text ?? '').replace(/\s+/g, ' ');

const rawText = (nodes = []) =>
  nodes
    .map((node) => {
      if (node.type === 'text') return node.data ?? '';
      if (node.type !== 'tag') return '';
      if (node.name === 'br') return '\n';
      return rawText(node.children ?? []);
    })
    .join('');

const imageText = (alt) => `[Image${String(alt ?? '').trim() ? `: ${String(alt).trim()}` : ''}]`;

const SAME_KEYS = ['bold', 'italic', 'strike', 'code', 'highlight', 'underline', 'link', 'math'];

const sameStyle = (a, b) => SAME_KEYS.every((key) => Boolean(a[key]) === Boolean(b[key]));

/** Inline spans: `{ text, bold, italic, strike, code, highlight, underline, link }`. */
const inlineOf = (nodes = [], style = {}) => {
  const spans = [];
  const push = (text, next) => {
    if (!text) return;
    const last = spans[spans.length - 1];
    if (last && sameStyle(last, next)) {
      last.text += text;
      return;
    }
    spans.push({ text, ...next });
  };

  const walk = (list, current) => {
    for (const node of list) {
      if (!node) continue;
      if (node.type === 'text') {
        push(collapse(node.data ?? ''), current);
        continue;
      }
      if (node.type !== 'tag') continue;

      const name = node.name;
      if (name === 'br') {
        push('\n', current);
        continue;
      }
      if (name === 'img') {
        push(imageText(node.attribs?.alt), { ...current, italic: true });
        continue;
      }
      if (name === 'input') {
        if (node.attribs?.type === 'checkbox') {
          push(node.attribs.checked !== undefined ? '☑ ' : '☐ ', current);
        }
        continue;
      }
      if (name === 'rt' || name === 'rp') continue;
      if (name === 'ruby') {
        const base = rawText(
          (node.children ?? []).filter((child) => !isTag(child, 'rt', 'rp')),
        ).trim();
        const reading = (node.children ?? [])
          .filter((child) => isTag(child, 'rt'))
          .map((child) => rawText(child.children).trim())
          .filter(Boolean)
          .join('、');
        push(reading ? `${base}（${reading}）` : base, current);
        continue;
      }
      if (
        (name === 'span' || name === 'div') &&
        (node.attribs?.class ?? '').split(/\s+/).some((value) => value === 'math' || value === 'math-block')
      ) {
        push(texToText(node.attribs?.['data-tex'] ?? ''), { ...current, math: true });
        continue;
      }
      if (name === 'strong' || name === 'b') {
        walk(node.children ?? [], { ...current, bold: true });
        continue;
      }
      if (name === 'em' || name === 'i') {
        walk(node.children ?? [], { ...current, italic: true });
        continue;
      }
      if (name === 'del' || name === 's' || name === 'strike') {
        walk(node.children ?? [], { ...current, strike: true });
        continue;
      }
      if (name === 'u' || name === 'ins') {
        walk(node.children ?? [], { ...current, underline: true });
        continue;
      }
      if (name === 'code' || name === 'kbd' || name === 'samp' || name === 'var') {
        walk(node.children ?? [], { ...current, code: true });
        continue;
      }
      if (name === 'mark') {
        walk(node.children ?? [], { ...current, highlight: true });
        continue;
      }
      if (name === 'a') {
        walk(node.children ?? [], { ...current, link: node.attribs?.href || undefined });
        continue;
      }
      if (name === 'p' || name === 'div') {
        push(' ', current);
        walk(node.children ?? [], current);
        continue;
      }

      walk(node.children ?? [], current);
    }
  };

  walk(nodes, style);

  if (spans.length > 0) {
    spans[0].text = spans[0].text.replace(/^\s+/, '');
    const last = spans[spans.length - 1];
    last.text = last.text.replace(/\s+$/, '');
  }

  return spans.filter((span) => span.text.length > 0);
};

const trimSpans = (spans) => {
  if (spans.length === 0) return spans;
  const first = spans[0];
  first.text = first.text.replace(/^\s+/, '');
  const last = spans[spans.length - 1];
  last.text = last.text.replace(/\s+$/, '');
  return spans.filter((span) => span.text.length > 0);
};

const mergeSpans = (spans) => {
  const merged = [];
  for (const span of spans) {
    if (!span.text) continue;
    const last = merged[merged.length - 1];
    if (last && sameStyle(last, span)) last.text += span.text;
    else merged.push({ ...span });
  }
  return trimSpans(merged);
};

const listOf = (node) => {
  const ordered = node.name === 'ol';
  const start = Number(node.attribs?.start) || 1;
  const items = [];
  let index = 0;

  for (const child of node.children ?? []) {
    if (!isTag(child, 'li')) continue;

    const spans = [];
    const children = [];
    let inline = [];
    const flush = () => {
      if (inline.length > 0) spans.push(...inlineOf(inline));
      inline = [];
    };

    for (const part of child.children ?? []) {
      if (isTag(part, 'ul', 'ol')) {
        flush();
        children.push(listOf(part));
      } else if (isTag(part, 'pre')) {
        flush();
        spans.push({ text: rawText(part.children ?? []), code: true });
      } else if (isTag(part, 'table')) {
        flush();
        const table = tableOf(part);
        if (table) children.push(table);
      } else {
        // Keep neighbour nodes together, so a space after an italic word is
        // not trimmed at the edge of its own run.
        inline.push(part);
      }
    }
    flush();

    items.push({
      marker: ordered ? `${start + index}.` : '•',
      spans: mergeSpans(spans),
      children,
    });
    index += 1;
  }

  return { type: 'list', items };
};

const tableOf = (node) => {
  const rows = [];
  let headerIndex = -1;

  const walk = (parent, inHead = false) => {
    for (const child of parent.children ?? []) {
      if (isTag(child, 'thead')) {
        walk(child, true);
      } else if (isTag(child, 'tbody', 'tfoot')) {
        walk(child, false);
      } else if (isTag(child, 'tr')) {
        const cells = (child.children ?? [])
          .filter((cell) => isTag(cell, 'td', 'th'))
          .map((cell) => ({
            spans: mergeSpans(inlineOf(cell.children ?? [])),
            align: cell.attribs?.align || '',
            header: cell.name === 'th',
          }));
        if (cells.length === 0) continue;
        if (inHead && headerIndex === -1) headerIndex = rows.length;
        rows.push(cells);
      }
    }
  };

  walk(node);
  if (rows.length === 0) return null;

  const hasHeader = headerIndex !== -1 || rows[0].some((cell) => cell.header);
  const width = Math.max(...rows.map((row) => row.length));
  const normalized = rows.map((row) => {
    const padded = [...row];
    while (padded.length < width) padded.push({ spans: [], align: '' });
    return padded;
  });

  const header = hasHeader ? normalized.shift() : [];
  return { type: 'table', header, rows: normalized };
};

const blocksOf = (nodes = []) => {
  const blocks = [];
  let inline = [];

  const flush = () => {
    const spans = trimSpans(mergeSpans(inline));
    if (spans.length > 0) blocks.push({ type: 'paragraph', spans });
    inline = [];
  };

  for (const node of nodes) {
    if (!node) continue;
    if (node.type === 'text') {
      if (collapse(node.data).trim()) inline.push(...inlineOf([node]));
      continue;
    }
    if (node.type !== 'tag') continue;

    if (!BLOCK_TAGS.has(node.name)) {
      inline.push(...inlineOf([node]));
      continue;
    }

    flush();

    if (node.name === 'div' && (node.attribs?.class ?? '').split(/\s+/).includes('math-block')) {
      const tex = node.attribs?.['data-tex'] ?? '';
      if (tex.trim()) blocks.push({ type: 'math', tex });
      continue;
    }

    if (/^h[1-6]$/.test(node.name)) {
      const spans = inlineOf(node.children ?? []);
      if (spans.length > 0) blocks.push({ type: 'heading', level: Number(node.name[1]), spans });
      continue;
    }

    if (node.name === 'p') {
      const spans = inlineOf(node.children ?? []);
      if (spans.length > 0) blocks.push({ type: 'paragraph', spans });
      continue;
    }

    if (node.name === 'ul' || node.name === 'ol') {
      const list = listOf(node);
      if (list.items.length > 0) blocks.push(list);
      continue;
    }

    if (node.name === 'table') {
      const table = tableOf(node);
      if (table) blocks.push(table);
      continue;
    }

    if (node.name === 'blockquote') {
      const children = blocksOf(node.children ?? []);
      if (children.length > 0) blocks.push({ type: 'blockquote', blocks: children });
      continue;
    }

    if (node.name === 'pre') {
      const text = rawText(node.children ?? []).replace(/\n$/, '');
      if (text.trim()) blocks.push({ type: 'code', text });
      continue;
    }

    if (node.name === 'hr') {
      blocks.push({ type: 'rule' });
      continue;
    }

    if (node.name === 'li') {
      const spans = inlineOf(node.children ?? []);
      if (spans.length > 0) blocks.push({ type: 'paragraph', spans });
      continue;
    }

    blocks.push(...blocksOf(node.children ?? []));
  }

  flush();
  return blocks;
};

const toBlocks = (markdown) => blocksOf(parseDocument(marked.parse(String(markdown ?? ''))).children ?? []);

const firstHeading = (blocks) => {
  const heading = blocks.find((block) => block.type === 'heading');
  return heading ? heading.spans.map((span) => span.text).join('').trim() || 'Note' : 'Note';
};

const flattenList = (list, depth = 0, output = []) => {
  for (const item of list.items) {
    output.push({ marker: item.marker, spans: item.spans, depth });
    for (const child of item.children) {
      if (child.type === 'list') flattenList(child, depth + 1, output);
    }
  }
  return output;
};

/* -------------------------------------------------------------------------- */
/*                                     PDF                                    */
/* -------------------------------------------------------------------------- */

const decodeFont = (value) => {
  const encoded = String(value ?? '').split(',').pop() ?? '';
  return Buffer.from(encoded, 'base64');
};

const FONTS = {
  Inter: {
    normal: decodeFont(interRegularData),
    bold: decodeFont(interBoldData),
    italics: decodeFont(interItalicData),
    bolditalics: decodeFont(interBoldItalicData),
  },
  MPlus: {
    normal: decodeFont(mplusRegularData),
    bold: decodeFont(mplusBoldData),
  },
  Mono: {
    normal: decodeFont(monoRegularData),
  },
};

let printer = null;
const getPrinter = () => {
  if (!printer) printer = new PdfPrinter(FONTS);
  return printer;
};

const CJK = /[\u2e80-\u2eff\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const CJK_RUN = /([\u2e80-\u2eff\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]+)/;
// Inter has no Greek, arrows, checkboxes or most maths signs. Those glyphs
// come from M PLUS, which already ships with the app for Japanese text.
const FALLBACK_RUN = /([\u0370-\u03ff\u2070-\u209f\u2190-\u21ff\u2200-\u22ff\u2300-\u23ff\u2460-\u24ff\u25a0-\u27bf\u2b00-\u2bff]+)/;
const POINT_SIZE = { h1: 23, h2: 15.5, h3: 13, h4: 11.5, h5: 11, h6: 11 };

const pdfRuns = (spans) => {
  const runs = [];
  // pdfmake trims a leading space at the start of an inline run, which glues
  // an italic word to the word after it. Move that space into the run before.
  const normalized = [];
  for (const span of spans) {
    const next = { ...span };
    if (next.text.startsWith(' ') && normalized.length > 0) {
      normalized[normalized.length - 1].text += ' ';
      next.text = next.text.replace(/^ +/, '');
    }
    if (next.text) normalized.push(next);
  }

  const pushRun = (span, piece, fallback, cjk) => {
    const run = {
      // M PLUS has no ⇌; ⇄ is the closest glyph it does have.
      text: piece.replace(/⇌/g, '⇄'),
      font: span.code ? 'Mono' : span.math || fallback || cjk ? 'MPlus' : 'Inter',
      bold: Boolean(span.bold) && !span.code,
      italics: Boolean(span.italic) && !span.code && !cjk && !fallback,
      color: span.link ? LINK_INK : undefined,
      background: span.highlight ? HIGHLIGHT : undefined,
      link: span.link || undefined,
      decoration: span.strike
        ? 'lineThrough'
        : span.underline || span.link
          ? 'underline'
          : undefined,
    };
    for (const key of Object.keys(run)) {
      if (run[key] === undefined) delete run[key];
    }
    if (!run.bold) delete run.bold;
    runs.push(run);
  };

  for (const span of normalized) {
    for (const piece of span.text.split(CJK_RUN)) {
      if (!piece) continue;
      const cjk = CJK.test(piece);
      if (cjk) {
        pushRun(span, piece, false, true);
        continue;
      }
      piece.split(FALLBACK_RUN).forEach((chunk, index) => {
        if (chunk) pushRun(span, chunk, index % 2 === 1, false);
      });
    }
  }

  return runs;
};

const pdfCell = (cell, header, fontSize) => {
  const runs = pdfRuns(cell.spans);
  if (header) for (const run of runs) if (run.font !== 'Mono') run.bold = true;
  return {
    text: runs.length > 0 ? runs : '',
    fontSize,
    lineHeight: 1.35,
    color: '#' + INK,
    margin: [6, 4, 6, 4],
    ...(cell.align === 'center' || cell.align === 'right' ? { alignment: cell.align } : {}),
  };
};

const pdfTable = (table) => {
  const rows = [];
  if (table.header.length > 0) {
    rows.push(table.header.map((cell) => ({ ...pdfCell(cell, true, 9), fillColor: '#' + TABLE_HEAD_FILL })));
  }
  for (const row of table.rows) rows.push(row.map((cell) => pdfCell(cell, false, 9)));

  return {
    table: {
      headerRows: table.header.length > 0 ? 1 : 0,
      widths: rows[0].map(() => '*'),
      body: rows,
      dontBreakRows: true,
    },
    layout: {
      hLineWidth: () => 0.6,
      vLineWidth: () => 0.6,
      hLineColor: () => '#' + RULE,
      vLineColor: () => '#' + RULE,
      paddingLeft: () => 0,
      paddingRight: () => 0,
      paddingTop: () => 0,
      paddingBottom: () => 0,
    },
    margin: [0, 2, 0, 9],
  };
};

let mathEngine = null;
const getMathJax = () => {
  if (!mathEngine) {
    const adaptor = liteAdaptor();
    RegisterHTMLHandler(adaptor);
    const tex = new TeX({ packages: AllPackages });
    const svg = new SVG({ fontCache: 'none' });
    mathEngine = { adaptor, doc: mathjax.document('', { InputJax: tex, OutputJax: svg }) };
  }
  return mathEngine;
};

const mathToSvg = async (tex) => {
  const { doc, adaptor } = getMathJax();
  const node = doc.convert(tex, { display: true });
  const wrapper = adaptor.outerHTML(node);
  // pdfmake needs the <svg> root; MathJax puts it inside <mjx-container>.
  const markup = /<svg[\s\S]*<\/svg>/.exec(wrapper)?.[0];
  if (!markup) throw new Error('MathJax returned no SVG');
  const widthEx = Number((/width="([\d.]+)ex"/.exec(markup) ?? [])[1] ?? 0);
  // MathJax reports width in ex. At 10.5 pt one ex is about 5.5 pt, so this
  // keeps display maths close to the size of the body text.
  return { svg: markup, width: widthEx > 0 ? Math.min(483, widthEx * 5.5) : 360 };
};

// All display maths is drawn before layout starts, because pdfmake builds
// pages synchronously once it has the content tree.
const prepareMath = async (blocks) => {
  const drawings = new Map();
  const collect = (list) => {
    for (const block of list) {
      if (block.type === 'math') drawings.set(block.tex, null);
      if (block.type === 'blockquote') collect(block.blocks);
    }
  };
  collect(blocks);

  await Promise.all(
    [...drawings.keys()].map(async (tex) => {
      try {
        drawings.set(tex, await mathToSvg(tex));
      } catch (error) {
        console.warn('Math could not be drawn for the PDF:', error);
        drawings.set(tex, false);
      }
    }),
  );
  return drawings;
};

const pdfBlocks = (blocks, mathDrawings = new Map()) => {
  const content = [];

  for (const block of blocks) {
    if (block.type === 'math') {
      const drawing = mathDrawings.get(block.tex);
      if (drawing) {
        content.push({ svg: drawing.svg, width: drawing.width, alignment: 'center', margin: [0, 2, 0, 10] });
      } else {
        content.push({
          text: texToText(block.tex),
          fontSize: 11,
          lineHeight: 1.4,
          color: '#' + INK,
          margin: [0, 2, 0, 10],
        });
      }
      continue;
    }
    if (block.type === 'heading') {
      content.push({
        text: pdfRuns(block.spans),
        fontSize: POINT_SIZE[`h${block.level}`] ?? 11,
        bold: true,
        color: '#' + HEADING_INK,
        lineHeight: 1.22,
        margin: [0, block.level === 1 ? 0 : 12, 0, block.level === 1 ? 10 : 5],
      });
      continue;
    }

    if (block.type === 'paragraph') {
      content.push({
        text: pdfRuns(block.spans),
        fontSize: 10.5,
        lineHeight: 1.5,
        color: '#' + INK,
        margin: [0, 0, 0, 6],
      });
      continue;
    }

    if (block.type === 'list') {
      for (const item of flattenList(block)) {
        content.push({
          text: [{ text: `${item.marker}  `, color: '#8A8880' }, ...pdfRuns(item.spans)],
          fontSize: 10.5,
          lineHeight: 1.45,
          color: '#' + INK,
          margin: [item.depth * 16, 0, 0, 3],
        });
      }
      content.push({ text: '', margin: [0, 0, 0, 4] });
      continue;
    }

    if (block.type === 'table') {
      content.push(pdfTable(block));
      continue;
    }

    if (block.type === 'blockquote') {
      for (const inner of pdfBlocks(block.blocks, mathDrawings)) {
        content.push({ ...inner, color: '#' + MUTED, margin: [12, 0, 0, 6] });
      }
      continue;
    }

    if (block.type === 'code') {
      content.push({
        text: block.text,
        font: 'Mono',
        fontSize: 8.5,
        lineHeight: 1.4,
        color: '#' + MUTED,
        background: '#' + CODE_FILL,
        preserveLeadingSpaces: true,
        margin: [0, 2, 0, 9],
      });
      continue;
    }

    if (block.type === 'rule') {
      content.push({
        canvas: [{ type: 'line', x1: 0, y1: 0, x2: 483, y2: 0, lineWidth: 0.7, lineColor: '#' + RULE }],
        margin: [0, 4, 0, 12],
      });
    }
  }

  return content.length > 0 ? content : [{ text: '' }];
};

const createPdf = async (markdown) => {
  const blocks = toBlocks(markdown);
  const title = firstHeading(blocks);
  const mathDrawings = await prepareMath(blocks);

  const document = getPrinter().createPdfKitDocument({
    pageSize: 'A4',
    pageMargins: [56, 56, 56, 56],
    info: { title, author: 'Notes', creator: 'Notes' },
    defaultStyle: { font: 'Inter', fontSize: 10.5, lineHeight: 1.5, color: '#' + INK },
    footer: (currentPage, pageCount) => ({
      columns: [
        { text: title, color: '#9A9791', fontSize: 8, width: '*' },
        { text: `${currentPage} / ${pageCount}`, color: '#9A9791', fontSize: 8, alignment: 'right' },
      ],
      margin: [56, 14, 56, 0],
    }),
    content: pdfBlocks(blocks, mathDrawings),
  });

  const chunks = [];
  document.on('data', (chunk) => chunks.push(chunk));
  await new Promise((resolve, reject) => {
    document.on('end', resolve);
    document.on('error', reject);
    document.end();
  });
  return Buffer.concat(chunks);
};

/* -------------------------------------------------------------------------- */
/*                                    DOCX                                    */
/* -------------------------------------------------------------------------- */

// Aptos ships with Microsoft 365 and Word. Word substitutes a similar sans on
// machines that do not have it, so the file still opens without a missing font.
const DOCX_FONT = 'Aptos';

const docxRuns = (spans, base = {}) => {
  const runs = [];
  for (const span of spans) {
    for (const piece of span.text.split(/(\n)/)) {
      if (!piece) continue;
      if (piece === '\n') {
        runs.push(new TextRun({ break: 1 }));
        continue;
      }
      runs.push(
        new TextRun({
          text: piece,
          font: span.code ? 'Courier New' : DOCX_FONT,
          size: span.code ? 18 : base.size ?? 22,
          bold: Boolean(span.bold || base.bold),
          italics: Boolean(span.italic || base.italic),
          strike: Boolean(span.strike || base.strike),
          underline: span.underline || span.link ? { type: UnderlineType.SINGLE } : undefined,
          color: span.link ? LINK_INK : base.color,
          shading: span.highlight ? { fill: HIGHLIGHT } : undefined,
        }),
      );
    }
  }
  return runs.length > 0 ? runs : [new TextRun({ text: '', font: DOCX_FONT })];
};

const docxHeading = (block) => {
  const levels = [
    HeadingLevel.TITLE,
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4,
    HeadingLevel.HEADING_5,
  ];
  return new Paragraph({
    heading: levels[Math.min(block.level - 1, levels.length - 1)],
    children: docxRuns(block.spans, { size: Math.round((POINT_SIZE[`h${block.level}`] ?? 11) * 2), bold: true, color: HEADING_INK }),
    spacing: { before: block.level === 1 ? 0 : 280, after: block.level === 1 ? 200 : 120, line: 260 },
    keepNext: true,
  });
};

const docxCell = (cell, header) =>
  new TableCell({
    shading: header ? { fill: TABLE_HEAD_FILL } : undefined,
    margins: { top: 70, bottom: 70, left: 110, right: 110 },
    children: [
      new Paragraph({
        children: docxRuns(cell.spans, { size: 20, bold: header }),
        spacing: { after: 0, line: 260 },
        alignment: cell.align === 'right' ? 'right' : cell.align === 'center' ? 'center' : 'left',
      }),
    ],
  });

const docxTable = (table) => {
  const rows = [];
  if (table.header.length > 0) {
    rows.push(new TableRow({ tableHeader: true, children: table.header.map((cell) => docxCell(cell, true)) }));
  }
  for (const row of table.rows) {
    rows.push(new TableRow({ children: row.map((cell) => docxCell(cell, false)) }));
  }

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: RULE },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: RULE },
      left: { style: BorderStyle.SINGLE, size: 4, color: RULE },
      right: { style: BorderStyle.SINGLE, size: 4, color: RULE },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: RULE },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: RULE },
    },
    rows,
  });
};

const docxBlocks = (blocks) => {
  const children = [];

  for (const block of blocks) {
    if (block.type === 'heading') {
      children.push(docxHeading(block));
      continue;
    }

    if (block.type === 'paragraph') {
      children.push(
        new Paragraph({
          children: docxRuns(block.spans),
          spacing: { after: 140, line: 300 },
        }),
      );
      continue;
    }

    if (block.type === 'math') {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: texToText(block.tex), font: DOCX_FONT, size: 24 })],
          alignment: 'center',
          spacing: { before: 120, after: 220, line: 300 },
        }),
      );
      continue;
    }

    if (block.type === 'list') {
      for (const item of flattenList(block)) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: `${item.marker}  `, font: DOCX_FONT, color: '8A8880' }), ...docxRuns(item.spans)],
            indent: { left: 360 + item.depth * 360, hanging: 240 },
            spacing: { after: 70, line: 290 },
          }),
        );
      }
      children.push(new Paragraph({ text: '', spacing: { after: 60 } }));
      continue;
    }

    if (block.type === 'table') {
      children.push(docxTable(block), new Paragraph({ text: '', spacing: { after: 100 } }));
      continue;
    }

    if (block.type === 'blockquote') {
      const lines = [];
      for (const child of block.blocks) {
        if (child.type === 'paragraph' || child.type === 'heading') {
          lines.push(child.spans);
        } else if (child.type === 'math') {
          lines.push([{ text: texToText(child.tex), math: true }]);
        } else if (child.type === 'list') {
          for (const item of flattenList(child)) {
            lines.push([{ text: `${item.marker}  ` }, ...item.spans]);
          }
        }
      }
      for (const spans of lines) {
        children.push(
          new Paragraph({
            children: docxRuns(spans, { color: MUTED }),
            border: { left: { style: BorderStyle.SINGLE, size: 12, color: 'D9D6CF', space: 10 } },
            indent: { left: 400 },
            spacing: { after: 120, line: 290 },
          }),
        );
      }
      continue;
    }

    if (block.type === 'code') {
      for (const line of block.text.split('\n')) {
        children.push(
          new Paragraph({
            shading: { fill: CODE_FILL },
            indent: { left: 180 },
            spacing: { after: 0, line: 240 },
            children: [new TextRun({ text: line || ' ', font: 'Courier New', size: 18, color: MUTED })],
          }),
        );
      }
      children.push(new Paragraph({ text: '', spacing: { after: 100 } }));
      continue;
    }

    if (block.type === 'rule') {
      children.push(
        new Paragraph({
          text: '',
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: RULE, space: 1 } },
          spacing: { after: 200 },
        }),
      );
    }
  }

  return children.length > 0 ? children : [new Paragraph('')];
};

const createDocx = async (markdown) => {
  const blocks = toBlocks(markdown);
  const document = new Document({
    creator: 'notes',
    title: firstHeading(blocks),
    styles: {
      default: {
        document: {
          run: { font: DOCX_FONT, size: 22, color: INK },
          paragraph: { spacing: { after: 140, line: 300 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 },
          },
        },
        children: docxBlocks(blocks),
      },
    ],
  });
  return Packer.toBuffer(document);
};

/* -------------------------------------------------------------------------- */

export async function exportDocument(markdown, format) {
  if (format === 'md') return new TextEncoder().encode(markdown);
  if (format === 'pdf') return createPdf(markdown);
  if (format === 'docx') return createDocx(markdown);
  throw new Error('Unknown download format.');
}
