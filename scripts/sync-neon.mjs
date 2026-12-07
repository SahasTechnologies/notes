import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { configure, pruneNotes, upsertNote } from '../src/integrations/neon-store.mjs';
import { getDatabaseUrl } from './load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const unquote = (value) => {
  const raw = String(value ?? '').trim();
  if (raw.startsWith('"') && raw.endsWith('"')) {
    try {
      return JSON.parse(raw);
    } catch {
      return raw.slice(1, -1);
    }
  }
  if (raw.startsWith("'") && raw.endsWith("'")) return raw.slice(1, -1).replace(/''/g, "'");
  return raw;
};

const frontmatter = (source) => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source);
  return match ? { block: match[1], body: match[2] } : { block: '', body: source };
};

const scalar = (block, key) => {
  const match = new RegExp(`^${key}:\\s*(.+?)\\s*$`, 'm').exec(block);
  return match ? unquote(match[1]) : '';
};

const tagsOf = (block) => {
  const inline = /^tags:\s*\[(.*)\]\s*$/m.exec(block);
  if (inline) {
    return inline[1]
      .split(',')
      .map((tag) => unquote(tag))
      .filter(Boolean);
  }

  const lines = block.split(/\r?\n/);
  const start = lines.findIndex((line) => /^tags:\s*$/.test(line));
  if (start < 0) return [];

  const tags = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const item = /^\s+-\s+(.+)$/.exec(lines[index]);
    if (!item) break;
    tags.push(unquote(item[1]));
  }
  return tags.filter(Boolean);
};

async function walk(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else if (entry.isFile() && entry.name.endsWith('.md')) files.push(full);
  }

  return files;
}

const databaseUrl = await getDatabaseUrl(root);

if (!databaseUrl) {
  console.error('No DATABASE_URL. Run `neon deploy` first.');
  process.exit(1);
}

configure(databaseUrl);

const files = await walk(path.join(root, 'src/content/wiki'));
const syncedSlugs = [];
let count = 0;

// The site build is the published set. Do not upload an untracked local draft
// that has not been committed yet just because the seed script can see it.
let tracked = null;
try {
  const { stdout } = await promisify(execFile)('git', [
    '-C',
    root,
    'ls-files',
    '-z',
    '--',
    'src/content/wiki',
  ]);
  tracked = new Set(stdout.split('\0').filter(Boolean));
} catch {
  // Not a Git checkout: sync everything.
}

for (const file of files) {
  const source = await fs.readFile(file, 'utf8');
  const { block, body } = frontmatter(source);
  const title = scalar(block, 'title');
  if (!title) continue;

  const relative = path.relative(root, file).replace(/\\/g, '/');
  if (tracked && !tracked.has(relative)) continue;

  const slug = path.relative(path.join(root, 'src/content/wiki'), file).replace(/\\/g, '/').replace(/\.md$/, '');
  const order = Number(scalar(block, 'order'));
  const updated = scalar(block, 'updated');

  await upsertNote({
    slug,
    title,
    description: scalar(block, 'description'),
    tags: tagsOf(block),
    subject: scalar(block, 'subject') || null,
    page: scalar(block, 'page') || null,
    section: scalar(block, 'section') || null,
    icon: scalar(block, 'icon') || 'FileText',
    body: body.trim(),
    updated: updated || null,
    order: Number.isFinite(order) ? order : 100,
    draft: scalar(block, 'draft') === 'true',
  });

  syncedSlugs.push(slug);
  count += 1;
}

// Local Markdown is the source of truth, so a note deleted or renamed on disk
// must not linger in the online copy.
const removed = await pruneNotes(syncedSlugs);
console.log(
  `Synced ${count} note${count === 1 ? '' : 's'} to Neon.` +
    (removed.length
      ? ` Removed ${removed.length} stale row${removed.length === 1 ? '' : 's'}.`
      : ''),
);
