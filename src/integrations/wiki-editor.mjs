import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Dev-only helper that lets the browser write the wiki.
 *
 *   POST /api/wiki/save     { slug, title, description, tags, subject, body }
 *   POST /api/wiki/subject  { name, color }
 *
 * The page endpoint writes src/content/wiki/<slug>.md with generated
 * frontmatter; the subject endpoint appends to src/content/subjects.json.
 *
 * None of this ships to the production build, which is why a static deploy
 * falls back to the editor's "Download .md" button.
 */

const CONTENT_DIR = 'src/content/wiki';
const SUBJECTS_FILE = 'src/content/subjects.json';
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COLORS = new Set(['pink', 'orange', 'red', 'purple', 'teal', 'blue', 'green', 'yellow']);
const MAX_BODY_BYTES = 1_000_000;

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

function toMarkdown({ title, description, tags, subject, body, order }) {
  const lines = ['---', `title: ${yamlString(title)}`];
  if (description) lines.push(`description: ${yamlString(description)}`);

  if (tags.length > 0) {
    lines.push('tags:');
    for (const tag of tags) lines.push(`  - ${yamlString(tag)}`);
  } else {
    lines.push('tags: []');
  }

  if (subject) lines.push(`subject: ${yamlString(subject)}`);
  lines.push(`updated: ${todayISO()}`);
  lines.push(`order: ${order}`, '---', '', body.trim(), '');
  return lines.join('\n');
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

async function readSubjects(file) {
  try {
    const list = JSON.parse(await fs.readFile(file, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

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

  return {
    name: 'wiki-editor',
    hooks: {
      'astro:config:setup': ({ config, updateConfig }) => {
        root = config.root instanceof URL ? fileURLToPath(config.root) : String(config.root);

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

                    if (route !== '/api/wiki/save' && route !== '/api/wiki/subject') return next();

                    if (req.method !== 'POST') {
                      return sendJson(res, 405, { error: 'Use POST to save.' });
                    }

                    try {
                      assertLocalRequest(req);
                      const payload = await readJsonBody(req);

                      if (route === '/api/wiki/subject') {
                        const name = String(payload.name ?? '').trim();
                        const color = String(payload.color ?? 'blue');
                        if (!name) throw badRequest('A subject name is required.');
                        if (!COLORS.has(color)) throw badRequest('Pick one of the subject colours.');

                        const file = path.resolve(root, SUBJECTS_FILE);
                        const list = await readSubjects(file);

                        const id = slugify(name);
                        if (!SLUG_PATTERN.test(id)) {
                          throw badRequest('That name needs at least one letter or number.');
                        }
                        if (list.some((entry) => entry.id === id)) {
                          throw badRequest(`A subject called “${name}” already exists.`);
                        }

                        list.push({
                          id,
                          name,
                          color,
                          order: list.length + 1,
                        });

                        await fs.mkdir(path.dirname(file), { recursive: true });
                        await fs.writeFile(file, `${JSON.stringify(list, null, 2)}\n`, 'utf8');

                        return sendJson(res, 200, { ok: true, id, name, color });
                      }

                      const title = String(payload.title ?? '').trim();
                      const requested = String(payload.slug ?? '').trim();
                      const segments = requested.split('/').filter(Boolean);
                      const nested =
                        segments.length > 1 && segments.every((part) => SLUG_PATTERN.test(part));
                      const slug = nested ? segments.join('/') : slugify(requested || title);
                      const subject = String(payload.subject ?? '').trim();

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
                      try {
                        const previous = await fs.readFile(file, 'utf8');
                        exists = true;
                        const match = /^order:\s*(\d+)\s*$/m.exec(previous);
                        if (match) order = Number(match[1]);
                      } catch {
                        // New page.
                      }

                      const originalSlug = String(payload.originalSlug ?? '').trim();
                      const renaming = Boolean(originalSlug) && originalSlug !== slug;
                      const ownsFile = payload.overwrite === true && !renaming;

                      if (exists && !ownsFile) {
                        throw badRequest('A page with that slug already exists. Open it and use Edit instead.', 409);
                      }

                      reloadSuppressedUntil = Date.now() + 4000;

                      await fs.mkdir(path.dirname(file), { recursive: true });
                      await fs.writeFile(
                        file,
                        toMarkdown({
                          title,
                          description: String(payload.description ?? '').trim(),
                          tags: normalizeTags(payload.tags),
                          subject,
                          body: String(payload.body ?? ''),
                          order,
                        }),
                        'utf8',
                      );

                      return sendJson(res, 200, {
                        ok: true,
                        slug,
                        updated: todayISO(),
                        file: `${CONTENT_DIR}/${slug}.md`,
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
