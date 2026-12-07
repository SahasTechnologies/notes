import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { icons } from 'lucide';
import { loadEnv } from 'vite';
import { configure as configureNeon, isConfigured, updateNoteSection, upsertNote } from './neon-store.mjs';

/**
 * Dev-only helper that lets the browser write the wiki.
 *
 *   POST /api/wiki/save     { slug, title, description, tags, subject, page, icon, body }
 *   POST /api/wiki/subject  { name, color, icon }
 *   PUT  /api/wiki/subject  { id, name, color, icon }
 *   POST /api/wiki/page     { subject, name, icon }
 *   POST /api/wiki/section  { pageId, name }
 *   POST /api/wiki/move     { slug, pageId, section }
 *
 * The save endpoint writes src/content/wiki/<slug>.md; subjects and pages
 * live in the two JSON files next to it. None of this ships to the production
 * build, which is why a static deploy falls back to "Download .md".
 */

const CONTENT_DIR = 'src/content/wiki';
const SUBJECTS_FILE = 'src/content/subjects.json';
const PAGES_FILE = 'src/content/pages.json';
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COLORS = new Set([
  'pink',
  'rose',
  'red',
  'coral',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'mint',
  'teal',
  'cyan',
  'sky',
  'blue',
  'indigo',
  'purple',
  'slate',
  'brown',
]);
const RESERVED_PAGE_SLUGS = new Set(['new', 'edit']);
// /subjects/new is the new-subject form, so a subject cannot take that id.
const RESERVED_SUBJECT_SLUGS = new Set(['new']);
const MAX_BODY_BYTES = 1_000_000;

const ICON_LOOKUP = new Map(Object.keys(icons).map((name) => [name.toLowerCase(), name]));

/** Resolve "book open" / "book-open" / "BookOpen" to a real Lucide name. */
const normalizeIcon = (value, fallback = 'FileText') => {
  const raw = String(value ?? '').trim();
  if (!raw) return fallback;
  if (icons[raw]) return raw;

  const pascal = raw
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');

  if (icons[pascal]) return pascal;
  return ICON_LOOKUP.get(pascal.toLowerCase()) ?? ICON_LOOKUP.get(raw.toLowerCase()) ?? fallback;
};

const yamlString = (value) => JSON.stringify(String(value ?? ''));

const todayISO = () => {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

const slugify = (value) =>
  String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

const normalizeTags = (value) => {
  const list = Array.isArray(value) ? value : String(value ?? '').split(',');
  return [...new Set(list.map((tag) => String(tag).trim()).filter(Boolean))];
};

function toMarkdown({ title, description, tags, subject, page, section, icon, body, order, extra = [] }) {
  const lines = ['---', `title: ${yamlString(title)}`];
  if (description) lines.push(`description: ${yamlString(description)}`);

  if (tags.length > 0) {
    lines.push('tags:');
    for (const tag of tags) lines.push(`  - ${yamlString(tag)}`);
  } else {
    lines.push('tags: []');
  }

  if (subject) lines.push(`subject: ${yamlString(subject)}`);
  if (page) lines.push(`page: ${yamlString(page)}`);
  if (section) lines.push(`section: ${yamlString(section)}`);
  if (icon) lines.push(`icon: ${yamlString(icon)}`);
  lines.push(`updated: ${todayISO()}`);
  lines.push(`order: ${order}`);
  // Keep scalar frontmatter this editor does not own, such as `draft: true`.
  for (const line of extra) lines.push(line);
  lines.push('---', '', body.trim(), '');
  return lines.join('\n');
}

const MANAGED_KEYS = new Set([
  'title',
  'description',
  'tags',
  'subject',
  'page',
  'section',
  'icon',
  'updated',
  'order',
]);

const frontmatterBlock = (source) => /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1] ?? '';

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

/** Read one scalar frontmatter value without pulling in a YAML parser. */
function readFrontmatterValue(source, key) {
  const match = new RegExp(`^${key}:\\s*(.+?)\\s*$`, 'm').exec(frontmatterBlock(source));
  return match ? unquote(match[1]) : '';
}

/** Read a tags list, inline ([a, b]) or block (- a). */
function readFrontmatterTags(source) {
  const block = frontmatterBlock(source);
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
}

/** Simple scalar frontmatter lines the save should not silently drop. */
function preservedFrontmatter(source) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source);
  if (!block) return [];

  const kept = [];
  for (const line of block[1].split(/\r?\n/)) {
    const match = /^([A-Za-z][\w-]*):\s+(\S.*)$/.exec(line);
    if (match && !MANAGED_KEYS.has(match[1])) kept.push(`${match[1]}: ${match[2]}`.trimEnd());
  }
  return kept;
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

const badRequest = (message, status = 400) => Object.assign(new Error(message), { status });

const DEV_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * The dev server will happily write files, so only accept requests that a
 * page on this machine made: a JSON content type, and — when the browser
 * sends one — a loopback Origin. This stops any other site open in the
 * browser from writing notes while `astro dev` is running.
 */
function assertLocalRequest(req) {
  const origin = req.headers.origin;
  if (origin && origin !== 'null') {
    let hostname = '';
    let host = '';
    try {
      const parsed = new URL(origin);
      hostname = parsed.hostname;
      host = parsed.host;
    } catch {
      hostname = '';
    }

    // Loopback, or the same host the request was addressed to (LAN dev).
    const sameHost = host !== '' && host === String(req.headers.host ?? '');
    if (!DEV_HOSTS.has(hostname) && !sameHost) {
      throw badRequest('Cross-origin writes are not allowed.', 403);
    }
  }

  const contentType = String(req.headers['content-type'] ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw badRequest('Send JSON with Content-Type: application/json.', 415);
  }
}

async function readJsonList(file) {
  let source;
  try {
    source = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw Object.assign(
      new Error(`Could not read ${path.basename(file)}. Nothing was changed.`),
      { status: 500 },
    );
  }

  let list;
  try {
    list = JSON.parse(source);
  } catch {
    throw Object.assign(
      new Error(`${path.basename(file)} is not valid JSON. Fix it before saving; nothing was changed.`),
      { status: 500 },
    );
  }

  if (!Array.isArray(list)) {
    throw Object.assign(
      new Error(`${path.basename(file)} must contain a JSON list. Nothing was changed.`),
      { status: 500 },
    );
  }

  return list;
}

const readSubjects = readJsonList;
const readPages = readJsonList;

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(badRequest('That is too large to save.', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(badRequest('Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

/** @returns {import('astro').AstroIntegration} */
export default function wikiEditor() {
  let root = process.cwd();
  let reloadSuppressedUntil = 0;

  /**
   * Only notes committed to Git are mirrored to the public database. A new or
   * private local note stays out of Neon until it is committed, so the online
   * copy can never expose something the site itself would not publish.
   */
  const isTrackedNote = (slug) => {
    try {
      const output = execFileSync(
        'git',
        ['-C', root, 'ls-files', '--', `${CONTENT_DIR}/${slug}.md`],
        { encoding: 'utf8' },
      );
      return output.trim() !== '';
    } catch {
      // No Git available: do not block local saves from being mirrored.
      return true;
    }
  };

  return {
    name: 'wiki-editor',
    hooks: {
      'astro:config:setup': ({ config, updateConfig }) => {
        root = config.root instanceof URL ? fileURLToPath(config.root) : String(config.root);

        // `neon deploy` writes DATABASE_URL to .env.local. The editor mirrors
        // each successful save there; if Neon is unavailable the Markdown file
        // is still the source of truth and the save still succeeds.
        const env = loadEnv('development', root, '');
        configureNeon(process.env.DATABASE_URL || env.DATABASE_URL);

        updateConfig({
          vite: {
            plugins: [
              {
                name: 'wiki-editor-save-api',
                apply: 'serve',
                configureServer(server) {
                  // Astro reloads the whole page whenever a content file changes.
                  // That is right for an editor and for hand edits, but during an
                  // autosave it would throw away the caret and the undo history
                  // every few seconds. The server still re-reads the file (the
                  // watcher keeps running, navigation renders fresh content); only
                  // the client-side full reload for our own writes is held back.
                  const suppressReloads = (channel) => {
                    if (!channel || channel.__wikiEditorPatched) return;
                    if (typeof channel.send !== 'function') return;

                    const send = channel.send.bind(channel);
                    channel.send = (...args) => {
                      const payload = args[0];
                      if (Date.now() < reloadSuppressedUntil && payload?.type === 'full-reload') return;
                      return send(...args);
                    };
                    channel.__wikiEditorPatched = true;
                  };

                  suppressReloads(server.hot);
                  if (server.ws && server.ws !== server.hot) suppressReloads(server.ws);

                  server.middlewares.use(async (req, res, next) => {
                    const url = new URL(req.url ?? '/', 'http://localhost');
                    const route = url.pathname;

                    if (
                      ![
                        '/api/wiki/save',
                        '/api/wiki/subject',
                        '/api/wiki/page',
                        '/api/wiki/section',
                        '/api/wiki/move',
                      ].includes(route)
                    ) {
                      return next();
                    }

                    const method = req.method ?? 'GET';
                    const allowed =
                      route === '/api/wiki/subject' || route === '/api/wiki/page'
                        ? ['POST', 'PUT']
                        : ['POST'];
                    if (!allowed.includes(method)) {
                      return sendJson(res, 405, { error: 'Method not allowed.' });
                    }

                    try {
                      assertLocalRequest(req);
                      const payload = await readJsonBody(req);

                      if (route === '/api/wiki/subject') {
                        const name = String(payload.name ?? '').trim();
                        const color = String(payload.color ?? 'blue');
                        const icon = normalizeIcon(payload.icon, 'BookOpen');
                        if (!name) throw badRequest('A subject name is required.');
                        if (!COLORS.has(color)) throw badRequest('Pick one of the subject colours.');

                        const file = path.resolve(root, SUBJECTS_FILE);
                        const list = await readSubjects(file);

                        if (method === 'PUT') {
                          const id = String(payload.id ?? '').trim();
                          const index = list.findIndex((entry) => entry.id === id);
                          if (index < 0) throw badRequest('That subject does not exist.', 404);

                          list[index] = { ...list[index], name, color, icon };
                          await fs.writeFile(file, `${JSON.stringify(list, null, 2)}\n`, 'utf8');
                          return sendJson(res, 200, { ok: true, id, name, color, icon });
                        }

                        const id = slugify(name);
                        if (!SLUG_PATTERN.test(id)) {
                          throw badRequest('That name needs at least one letter or number.');
                        }
                        if (RESERVED_SUBJECT_SLUGS.has(id)) {
                          throw badRequest('“new” is a reserved subject name.');
                        }
                        if (list.some((entry) => entry.id === id)) {
                          throw badRequest(`A subject called “${name}” already exists.`);
                        }

                        list.push({
                          id,
                          name,
                          color,
                          icon,
                          order: list.length + 1,
                        });

                        await fs.mkdir(path.dirname(file), { recursive: true });
                        await fs.writeFile(file, `${JSON.stringify(list, null, 2)}\n`, 'utf8');

                        return sendJson(res, 200, { ok: true, id, name, color, icon });
                      }

                      if (route === '/api/wiki/page') {
                        const name = String(payload.name ?? '').trim();
                        const icon = normalizeIcon(payload.icon, 'FileText');
                        if (!name) throw badRequest('A page needs a name.');

                        const file = path.resolve(root, PAGES_FILE);
                        if (method === 'PUT') {
                          const id = String(payload.id ?? '').trim();
                          const list = await readPages(file);
                          const index = list.findIndex((entry) => entry.id === id);
                          if (index < 0) throw badRequest('That page does not exist.', 404);

                          list[index] = { ...list[index], name, icon };
                          await fs.writeFile(file, `${JSON.stringify(list, null, 2)}\n`, 'utf8');
                          return sendJson(res, 200, { ok: true, id, name, icon });
                        }

                        const subject = String(payload.subject ?? '').trim();
                        const slug = slugify(name);
                        if (!SLUG_PATTERN.test(slug)) {
                          throw badRequest('That name needs at least one letter or number.');
                        }
                        if (RESERVED_PAGE_SLUGS.has(slug)) {
                          throw badRequest('“new” and “edit” are reserved page names.');
                        }

                        const subjects = await readSubjects(path.resolve(root, SUBJECTS_FILE));
                        if (!subjects.some((entry) => entry.id === subject)) {
                          throw badRequest('That subject does not exist yet.');
                        }

                        const list = await readPages(file);
                        const id = `${subject}/${slug}`;
                        if (list.some((entry) => entry.id === id)) {
                          throw badRequest(`A page called “${name}” already exists here.`, 409);
                        }

                        list.push({ id, subject, name, icon, order: list.length + 1 });
                        await fs.mkdir(path.dirname(file), { recursive: true });
                        await fs.writeFile(file, `${JSON.stringify(list, null, 2)}\n`, 'utf8');

                        return sendJson(res, 200, { ok: true, id, slug, name, icon });
                      }

                      if (route === '/api/wiki/section') {
                        const pageId = String(payload.pageId ?? '').trim();
                        const name = String(payload.name ?? '')
                          .replace(/\s+/g, ' ')
                          .trim();
                        if (!name) throw badRequest('A subheading needs a name.');
                        if (name.length > 80) throw badRequest('That subheading name is too long.');

                        const file = path.resolve(root, PAGES_FILE);
                        const list = await readPages(file);
                        const index = list.findIndex((entry) => entry.id === pageId);
                        if (index < 0) throw badRequest('That page does not exist.', 404);

                        const sections = Array.isArray(list[index].sections)
                          ? list[index].sections.filter(
                              (section) =>
                                section && typeof section.id === 'string' && typeof section.name === 'string',
                            )
                          : [];

                        if (sections.some((section) => section.name.toLowerCase() === name.toLowerCase())) {
                          throw badRequest(`“${name}” is already a subheading here.`, 409);
                        }

                        let id = slugify(name) || 'section';
                        let suffix = 2;
                        while (sections.some((section) => section.id === id)) {
                          id = `${slugify(name) || 'section'}-${suffix}`;
                          suffix += 1;
                        }

                        list[index] = { ...list[index], sections: [...sections, { id, name }] };
                        await fs.writeFile(file, `${JSON.stringify(list, null, 2)}\n`, 'utf8');

                        return sendJson(res, 200, { ok: true, id, name });
                      }

                      if (route === '/api/wiki/move') {
                        const slug = String(payload.slug ?? '').trim();
                        const pageId = String(payload.pageId ?? '').trim();
                        const section = String(payload.section ?? '').trim();
                        const parts = slug.split('/').filter(Boolean);

                        if (!parts.length || !parts.every((part) => SLUG_PATTERN.test(part))) {
                          throw badRequest('That note slug is not valid.');
                        }

                        const pages = await readPages(path.resolve(root, PAGES_FILE));
                        const page = pages.find((entry) => entry.id === pageId);
                        if (!page) throw badRequest('That page does not exist.', 404);

                        const sections = Array.isArray(page.sections)
                          ? page.sections.filter(
                              (entry) =>
                                entry && typeof entry.id === 'string' && typeof entry.name === 'string',
                            )
                          : [];
                        if (section && !sections.some((entry) => entry.id === section)) {
                          throw badRequest('That subheading does not exist in this page.');
                        }

                        const directory = path.resolve(root, CONTENT_DIR);
                        const file = path.resolve(directory, `${slug}.md`);
                        if (!file.startsWith(directory + path.sep)) {
                          throw badRequest('That note slug is not allowed.');
                        }

                        let source;
                        try {
                          source = await fs.readFile(file, 'utf8');
                        } catch {
                          throw badRequest('That note does not exist.', 404);
                        }

                        if (readFrontmatterValue(source, 'page') !== pageId) {
                          throw badRequest('That note is not in this page.', 409);
                        }

                        const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source);
                        if (!block) throw badRequest('That note has no frontmatter.');

                        const lines = block[1]
                          .split(/\r?\n/)
                          .filter((line) => !/^\s*section:\s*/.test(line));
                        if (section) lines.push(`section: ${yamlString(section)}`);

                        const updatedSource = `---\n${lines.join('\n')}\n---${source.slice(block.index + block[0].length)}`;
                        await fs.writeFile(file, updatedSource, 'utf8');

                        let synced = null;
                        if (isConfigured() && isTrackedNote(slug)) {
                          try {
                            // Zero rows means the note was never mirrored; the
                            // local move still succeeded, so do not warn.
                            synced = (await updateNoteSection(slug, section)) > 0 ? true : null;
                          } catch (error) {
                            synced = false;
                            console.warn(`[neon] Could not update ${slug}: ${error?.message ?? error}`);
                          }
                        }

                        return sendJson(res, 200, { ok: true, slug, section, synced });
                      }

                      const title = String(payload.title ?? '').trim();
                      const requested = String(payload.slug ?? '').trim();
                      const segments = requested.split('/').filter(Boolean);
                      const nested =
                        segments.length > 1 && segments.every((part) => SLUG_PATTERN.test(part));
                      const slug = nested ? segments.join('/') : slugify(requested || title);
                      let subject = String(payload.subject ?? '').trim();
                      const pageId = String(payload.page ?? '').trim();

                      // A note inside a page belongs to that page's subject; the
                      // page wins over anything the client sent.
                      if (pageId) {
                        const pages = await readPages(path.resolve(root, PAGES_FILE));
                        const page = pages.find((entry) => entry.id === pageId);
                        if (!page) throw badRequest('That page does not exist yet.');
                        subject = page.subject;
                      }

                      if (!title) throw badRequest('A title is required.');
                      if (!nested && ((requested && !SLUG_PATTERN.test(requested)) || !SLUG_PATTERN.test(slug))) {
                        throw badRequest('The slug may only use lowercase letters, numbers and hyphens.');
                      }
                      if (subject) {
                        if (!SLUG_PATTERN.test(subject)) throw badRequest('That subject is not valid.');

                        const subjects = await readSubjects(path.resolve(root, SUBJECTS_FILE));
                        if (!subjects.some((entry) => entry.id === subject)) {
                          throw badRequest('That subject does not exist yet.');
                        }
                      }

                      const directory = path.resolve(root, CONTENT_DIR);
                      const file = path.resolve(directory, `${slug}.md`);
                      if (!file.startsWith(directory + path.sep)) {
                        throw badRequest('That slug is not allowed.');
                      }

                      // Keep the note's place in the sidebar when editing, and
                      // never overwrite an existing note from the "new page" form.
                      let order = 100;
                      let exists = false;
                      let previous = '';
                      try {
                        previous = await fs.readFile(file, 'utf8');
                        exists = true;
                        const match = /^order:\s*(\d+)\s*$/m.exec(previous);
                        if (match) order = Number(match[1]);
                      } catch (error) {
                        // Only a missing file is a new note; any other read
                        // error must abort rather than overwrite what is there.
                        if (error?.code !== 'ENOENT') {
                          throw Object.assign(
                            new Error('Could not read the existing note. Nothing was overwritten.'),
                            { status: 500 },
                          );
                        }
                      }

                      const originalSlug = String(payload.originalSlug ?? '').trim();
                      const renaming = Boolean(originalSlug) && originalSlug !== slug;
                      const ownsFile = payload.overwrite === true && !renaming;

                      if (exists && !ownsFile) {
                        throw badRequest('A page with that slug already exists. Open it and use Edit instead.', 409);
                      }

                      reloadSuppressedUntil = Date.now() + 4000;

                      // The note page no longer edits summaries or tags. When
                      // those fields are absent, keep whatever is on disk
                      // instead of wiping it; the same goes for the section a
                      // note was dragged into.
                      const description =
                        payload.description === undefined
                          ? readFrontmatterValue(previous, 'description')
                          : String(payload.description ?? '').trim();
                      const tags =
                        payload.tags === undefined
                          ? readFrontmatterTags(previous)
                          : normalizeTags(payload.tags);
                      const section =
                        payload.section === undefined
                          ? readFrontmatterValue(previous, 'section')
                          : String(payload.section ?? '').trim();
                      const icon = normalizeIcon(payload.icon, 'FileText');
                      const body = String(payload.body ?? '');

                      await fs.mkdir(path.dirname(file), { recursive: true });
                      await fs.writeFile(
                        file,
                        toMarkdown({
                          title,
                          description,
                          tags,
                          subject,
                          page: pageId,
                          section,
                          icon,
                          body,
                          order,
                          extra: preservedFrontmatter(previous),
                        }),
                        'utf8',
                      );

                      let synced = null;
                      if (isConfigured() && isTrackedNote(slug)) {
                        try {
                          await upsertNote({
                            slug,
                            title,
                            description,
                            tags,
                            subject,
                            page: pageId,
                            section,
                            icon,
                            body,
                            updated: todayISO(),
                            order,
                            draft: readFrontmatterValue(previous, 'draft') === 'true',
                          });
                          synced = true;
                        } catch (error) {
                          synced = false;
                          console.warn(`[neon] Could not sync ${slug}: ${error?.message ?? error}`);
                        }
                      }

                      return sendJson(res, 200, {
                        ok: true,
                        slug,
                        updated: todayISO(),
                        file: `${CONTENT_DIR}/${slug}.md`,
                        synced,
                      });
                    } catch (error) {
                      const status = typeof error?.status === 'number' ? error.status : 500;
                      return sendJson(res, status, { error: error?.message ?? 'Could not save.' });
                    }
                  });
                },
              },
            ],
          },
        });
      },
    },
  };
}
