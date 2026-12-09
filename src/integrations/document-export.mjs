import fontkit from '@pdf-lib/fontkit';
import { BorderStyle, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { marked } from 'marked';
import { PDFDocument, rgb } from 'pdf-lib';
import sanitizeHtml from 'sanitize-html';
import mplusBoldData from '../assets/fonts/MPLUS1p-Bold.ttf?inline';
import mplusRegularData from '../assets/fonts/MPLUS1p-Regular.ttf?inline';

export const DOWNLOAD_FORMATS = new Set(['md', 'pdf', 'docx']);

export const contentTypes = {
  md: 'text/markdown; charset=utf-8',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const imageText = (token) => {
  const alt = String(token.text ?? token.alt ?? '').trim();
  return `[Image${alt ? `: ${alt}` : ''}]`;
};

const stripHtml = (value) => {
  const html = String(value ?? '')
    .replace(
      /<ruby\b[^>]*>([\s\S]*?)<rt\b[^>]*>([\s\S]*?)<\/rt>([\s\S]*?)<\/ruby>/gi,
      (_match, base, reading) => `${base}（${reading}）`,
    )
    .replace(/<img\b[^>]*alt="([^"]*)"[^>]*>/gi, '\n[Image: $1]\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|pre)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' | ');

  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

/**
 * Marked splits one raw <ruby> element into several inline tokens. Join a
 * ruby run back together and turn it into plain text for PDF and DOCX, where
 * ruby is not available. The displayed form is base（reading）.
 */
const flattenRubyTokens = (tokens = []) => {
  const output = [];
  let ruby = null;
  const textOf = (token) =>
    String(token.type === 'html' ? (token.raw ?? token.text ?? '') : (token.text ?? token.raw ?? ''));
  const pushPlain = (parts) => {
    const plain = stripHtml(parts.map(textOf).join('')).trim();
    if (plain) output.push({ type: 'text', text: plain, raw: plain });
  };

  for (const token of tokens) {
    if (ruby) {
      ruby.push(token);
      if (token.type === 'html' && /<\/ruby>/i.test(textOf(token))) {
        pushPlain(ruby);
        ruby = null;
      }
      continue;
    }

    if (token.type === 'html') {
      const raw = textOf(token);
      if (/<ruby\b[^>]*>/i.test(raw)) {
        if (/<\/ruby>/i.test(raw)) pushPlain([token]);
        else ruby = [token];
        continue;
      }
    }

    output.push(token);
  }

  if (ruby) pushPlain(ruby);
  return output;
};

/** Plain text from marked's inline tokens, without Markdown punctuation. */
const inlineText = (tokens = []) =>
  flattenRubyTokens(tokens)
    .map((token) => {
      if (token.type === 'image') return imageText(token);
      if (token.type === 'br') return '\n';
      if (token.type === 'html') return stripHtml(token.raw ?? token.text ?? '');
      if (Array.isArray(token.tokens) && token.tokens.length > 0) return inlineText(token.tokens);
      return String(token.text ?? token.raw ?? '');
    })
    .join('');

const textRuns = (tokens = [], style = {}) =>
  flattenRubyTokens(tokens).flatMap((token) => {
    if (token.type === 'strong') return textRuns(token.tokens, { ...style, bold: true });
    if (token.type === 'em') return textRuns(token.tokens, { ...style, italics: true });
    if (token.type === 'del') return textRuns(token.tokens, { ...style, strike: true });
    if (token.type === 'link') return textRuns(token.tokens, style);
    if (token.type === 'br') return [new TextRun({ break: 1 })];
    if (token.type === 'image') return [new TextRun({ text: imageText(token), italics: true, ...style })];
    if (token.type === 'codespan') {
      return [new TextRun({ text: String(token.text ?? ''), font: 'Courier New', ...style })];
    }
    if (token.type === 'html') return [new TextRun({ text: stripHtml(token.raw ?? token.text ?? ''), ...style })];
    if (Array.isArray(token.tokens) && token.tokens.length > 0) return textRuns(token.tokens, style);
    return [new TextRun({ text: String(token.text ?? token.raw ?? ''), ...style })];
  });

const firstHeading = (tokens) => {
  const heading = tokens.find((token) => token.type === 'heading');
  return heading ? inlineText(heading.tokens ?? [{ text: heading.text }]).trim() : 'Note';
};

const markdownToTokens = (markdown) => marked.lexer(String(markdown ?? ''), { gfm: true });

const htmlTextBlocks = (html) =>
  stripHtml(html)
    .split(/\n+/)
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text) => ({ type: 'text', text }));

const tableFromHtml = (html) => {
  const rows = [...String(html).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((row) =>
      [...row[1].matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((cell) =>
        stripHtml(cell[2]).replace(/\s+/g, ' ').trim(),
      ),
    )
    .filter((row) => row.length > 0);

  if (rows.length === 0) return null;
  const hasHeader = /<th\b/i.test(html);
  const header = hasHeader ? rows.shift() : [];
  return { type: 'table', header, rows };
};

/** Split a raw HTML block into text and real tables for both exporters. */
const htmlBlocks = (html) => {
  const blocks = [];
  const source = String(html ?? '');
  const tablePattern = /<table\b[^>]*>[\s\S]*?<\/table>/gi;
  let offset = 0;
  let match;

  while ((match = tablePattern.exec(source)) !== null) {
    blocks.push(...htmlTextBlocks(source.slice(offset, match.index)));
    const table = tableFromHtml(match[0]);
    if (table) blocks.push(table);
    offset = match.index + match[0].length;
  }
  blocks.push(...htmlTextBlocks(source.slice(offset)));
  return blocks;
};

const tableModel = (token) => ({
  type: 'table',
  header: token.header.map((cell) => inlineText(cell.tokens)),
  rows: token.rows.map((row) => row.map((cell) => inlineText(cell.tokens))),
});

/* -------------------------------------------------------------------------- */
/*                                    DOCX                                    */
/* -------------------------------------------------------------------------- */

const docxCell = (text, header = false) =>
  new TableCell({
    ...(header ? { shading: { fill: 'F2F1EE' } } : {}),
    children: [
      new Paragraph({
        children: [new TextRun({ text, bold: header })],
        spacing: { after: 0 },
      }),
    ],
  });

const docxTable = (table) => {
  const tableRows = [];
  if (table.header.length > 0) {
    tableRows.push(
      new TableRow({
        tableHeader: true,
        children: table.header.map((cell) => docxCell(cell, true)),
      }),
    );
  }
  for (const row of table.rows) {
    tableRows.push(new TableRow({ children: row.map((cell) => docxCell(cell)) }));
  }

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: tableRows,
  });
};

const docxChildren = (tokens) => {
  const children = [];

  for (const token of tokens) {
    if (token.type === 'space') continue;

    if (token.type === 'heading') {
      const levels = [
        HeadingLevel.TITLE,
        HeadingLevel.HEADING_1,
        HeadingLevel.HEADING_2,
        HeadingLevel.HEADING_3,
        HeadingLevel.HEADING_4,
        HeadingLevel.HEADING_5,
      ];
      children.push(
        new Paragraph({
          heading: levels[Math.min(Math.max(token.depth - 1, 0), levels.length - 1)],
          children: textRuns(token.tokens ?? [{ text: token.text }]),
          spacing: { before: token.depth === 1 ? 0 : 240, after: 150 },
        }),
      );
      continue;
    }

    if (token.type === 'paragraph') {
      children.push(
        new Paragraph({
          children: textRuns(token.tokens ?? [{ text: token.text }]),
          spacing: { after: 160, line: 300 },
        }),
      );
      continue;
    }

    if (token.type === 'list') {
      token.items.forEach((item, index) => {
        const prefix = item.task ? (item.checked ? '☑ ' : '☐ ') : token.ordered ? `${Number(token.start || 1) + index}. ` : '• ';
        children.push(
          new Paragraph({
            children: [new TextRun({ text: prefix }), ...textRuns(item.tokens)],
            indent: { left: 420 },
            spacing: { after: 70, line: 280 },
          }),
        );
      });
      continue;
    }

    if (token.type === 'code') {
      const lines = String(token.text ?? '').split('\n');
      lines.forEach((line) => {
        children.push(
          new Paragraph({
            shading: { fill: 'F7F6F3' },
            indent: { left: 260 },
            spacing: { after: 20, line: 240 },
            children: [
              new TextRun({
                text: line || ' ',
                font: 'Courier New',
                size: 18,
              }),
            ],
          }),
        );
      });
      continue;
    }

    if (token.type === 'table') {
      children.push(docxTable(tableModel(token)), new Paragraph({ text: '', spacing: { after: 120 } }));
      continue;
    }

    if (token.type === 'blockquote') {
      const quote = token.tokens
        ? docxChildren(token.tokens).filter((child) => child instanceof Paragraph)
        : [new Paragraph({ children: textRuns([{ text: token.text }]) })];
      children.push(...quote);
      continue;
    }

    if (token.type === 'hr') {
      children.push(
        new Paragraph({
          text: '',
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D9D9D9', space: 1 } },
          spacing: { after: 180 },
        }),
      );
      continue;
    }

    if (token.type === 'html') {
      for (const block of htmlBlocks(token.text)) {
        if (block.type === 'table') {
          children.push(docxTable(block), new Paragraph({ text: '', spacing: { after: 120 } }));
          continue;
        }
        for (const line of block.text.split('\n')) {
          if (!line.trim()) continue;
          children.push(
            new Paragraph({
              children: [new TextRun({ text: line.trim(), size: 22 })],
              spacing: { after: 160, line: 300 },
            }),
          );
        }
      }
    }
  }

  return children.length > 0 ? children : [new Paragraph('')];
};

const createDocx = async (markdown) => {
  const tokens = markdownToTokens(markdown);
  const document = new Document({
    creator: 'notes',
    title: firstHeading(tokens),
    sections: [{ properties: {}, children: docxChildren(tokens) }],
  });
  return Packer.toBuffer(document);
};

/* -------------------------------------------------------------------------- */
/*                                     PDF                                    */
/* -------------------------------------------------------------------------- */

const decodeInlineFont = (value) => {
  const encoded = String(value ?? '').split(',').pop() ?? '';
  return Uint8Array.from(Buffer.from(encoded, 'base64'));
};

const pdfText = (value) =>
  String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[\u{1f000}-\u{1faff}]/gu, '');

const wrapPdfLines = (text, font, size, width) => {
  const lines = [];
  for (const paragraph of pdfText(text).split('\n')) {
    if (!paragraph.trim()) {
      lines.push('');
      continue;
    }

    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next;
        continue;
      }

      if (line) lines.push(line);
      if (font.widthOfTextAtSize(word, size) <= width) {
        line = word;
        continue;
      }

      let part = '';
      for (const character of word) {
        if (font.widthOfTextAtSize(part + character, size) > width) {
          lines.push(part);
          part = character;
        } else {
          part += character;
        }
      }
      line = part;
    }
    lines.push(line);
  }
  return lines;
};

const createPdf = async (markdown) => {
  const tokens = markdownToTokens(markdown);
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);
  // Embed the full font. pdf-lib's subsetter drops glyphs for this font, which
  // leaves blank letters in the PDF, so every character must come from the
  // complete font file.
  const regular = await document.embedFont(decodeInlineFont(mplusRegularData));
  const bold = await document.embedFont(decodeInlineFont(mplusBoldData));
  const mono = regular;
  const width = 595.28;
  const height = 841.89;
  const margin = 56;
  const ink = rgb(0.216, 0.208, 0.184);
  const muted = rgb(0.357, 0.353, 0.337);
  let page = document.addPage([width, height]);
  let y = height - margin;

  document.setTitle(firstHeading(tokens));
  document.setAuthor('notes');

  const newPage = () => {
    page = document.addPage([width, height]);
    y = height - margin;
  };

  const ensure = (amount) => {
    if (y - amount < margin) newPage();
  };

  const write = (text, options = {}) => {
    const size = options.size ?? 11;
    const font = options.font ?? regular;
    const lineHeight = options.lineHeight ?? size * 1.5;
    const indent = options.indent ?? 0;
    const color = options.color ?? ink;
    const lines = wrapPdfLines(text, font, size, width - margin * 2 - indent);

    y -= options.spaceBefore ?? 0;
    for (const line of lines) {
      ensure(lineHeight);
      if (line) page.drawText(line, { x: margin + indent, y: y - size * 0.86, size, font, color });
      y -= lineHeight;
    }
    y -= options.spaceAfter ?? 0;
  };

  const rule = () => {
    ensure(12);
    page.drawLine({
      start: { x: margin, y: y - 5 },
      end: { x: width - margin, y: y - 5 },
      thickness: 0.7,
      color: rgb(0.88, 0.88, 0.87),
    });
    y -= 12;
  };

  const writeTable = (table) => {
    if (table.header.length > 0) {
      write(table.header.join(' | '), { font: bold, size: 9, lineHeight: 13, spaceAfter: 2 });
    }
    for (const row of table.rows) {
      write(row.join(' | '), { size: 9, lineHeight: 13, spaceAfter: 2 });
    }
    y -= 4;
  };

  for (const token of tokens) {
    if (token.type === 'space') continue;

    if (token.type === 'heading') {
      const size = token.depth === 1 ? 24 : token.depth === 2 ? 16 : 13;
      write(inlineText(token.tokens ?? [{ text: token.text }]), {
        size,
        font: bold,
        lineHeight: size * 1.3,
        spaceBefore: token.depth === 1 ? 0 : 14,
        spaceAfter: 8,
      });
      continue;
    }

    if (token.type === 'paragraph') {
      write(inlineText(token.tokens ?? [{ text: token.text }]), { spaceAfter: 7 });
      continue;
    }

    if (token.type === 'list') {
      token.items.forEach((item, index) => {
        const prefix = item.task ? (item.checked ? '[x] ' : '[ ] ') : token.ordered ? `${Number(token.start || 1) + index}. ` : '- ';
        write(`${prefix}${inlineText(item.tokens)}`, { indent: 14, lineHeight: 16, spaceAfter: 2 });
      });
      continue;
    }

    if (token.type === 'code') {
      for (const line of String(token.text ?? '').split('\n')) {
        write(line || ' ', { font: mono, size: 8.5, lineHeight: 12, indent: 12, color: muted });
      }
      y -= 4;
      continue;
    }

    if (token.type === 'table') {
      writeTable(tableModel(token));
      continue;
    }

    if (token.type === 'blockquote') {
      write(inlineText(token.tokens ?? [{ text: token.text }]), { indent: 16, color: muted, spaceAfter: 7 });
      continue;
    }

    if (token.type === 'hr') {
      rule();
      continue;
    }

    if (token.type === 'html') {
      for (const block of htmlBlocks(token.text)) {
        if (block.type === 'table') writeTable(block);
        else write(block.text, { spaceAfter: 7 });
      }
    }
  }

  return document.save();
};

/* -------------------------------------------------------------------------- */

export async function exportDocument(markdown, format) {
  if (format === 'md') return new TextEncoder().encode(markdown);
  if (format === 'pdf') return createPdf(markdown);
  if (format === 'docx') return createDocx(markdown);
  throw new Error('Unknown download format.');
}
