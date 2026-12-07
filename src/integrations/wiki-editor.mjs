import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Dev-only helper that lets the in-browser editor save a page.
 *
 * It hooks a Vite dev-server middleware that accepts
 *   POST /api/wiki/save  { slug, title, description, tags, body }
 * and writes src/content/wiki/<slug>.md with generated frontmatter.
 *
 * Nothing here ships to the production build, which is why a static
 * deploy falls back to the editor's "Download .md" button.
 */

const CONTENT_DIR = 'src/content/wiki';
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_BODY_BYTES = 1_000_000;

const yamlString = (value) => JSON.stringify(String(value ?? ''));

function toMarkdown({ title, description, tags, body, order }) {
  const lines = ['---', `title: ${yamlString(title)}`];
  if (description) lines.push(`description: ${yamlString(description)}`);
  if (tags.length > 0) {
    lines.push('tags:');
    for (const tag of tags) lines.push(`  - ${yamlString(tag)}`);
  } else {
    lines.push('tags: []');
  }
  lines.push(`updated: ${new Date().toISOString().slice(0, 10)}`);
  lines.push(`order: ${order}`, '---', '', body.trim(), '');
  return lines.join('\n');
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Page is too large to save.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('Invalid JSON body.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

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

/** @returns {import('astro').AstroIntegration} */
export default function wikiEditor() {
  let root = process.cwd();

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
                  server.middlewares.use(async (req, res, next) => {
                    const url = new URL(req.url ?? '/', 'http://localhost');
                    if (url.pathname !== '/api/wiki/save') return next();

                    if (req.method !== 'POST') {
                      return sendJson(res, 405, { error: 'Use POST to save a page.' });
                    }

                    try {
                      const payload = await readJsonBody(req);
                      const title = String(payload.title ?? '').trim();
                      const requested = String(payload.slug ?? '').trim();
                      const slug = slugify(requested || title);

                      if (!title) throw Object.assign(new Error('A title is required.'), { status: 400 });
                      if ((requested && !SLUG_PATTERN.test(requested)) || !SLUG_PATTERN.test(slug)) {
                        throw Object.assign(
                          new Error('The slug may only use lowercase letters, numbers and hyphens.'),
                          { status: 400 },
                        );
                      }

                      const directory = path.resolve(root, CONTENT_DIR);
                      const file = path.resolve(directory, `${slug}.md`);
                      if (!file.startsWith(directory + path.sep)) {
                        throw Object.assign(new Error('That slug is not allowed.'), { status: 400 });
                      }

                      // Keep the page's place in the sidebar when editing.
                      let order = 100;
                      try {
                        const previous = await fs.readFile(file, 'utf8');
                        const match = /^order:\s*(\d+)\s*$/m.exec(previous);
                        if (match) order = Number(match[1]);
                      } catch {
                        // New page.
                      }

                      await fs.mkdir(directory, { recursive: true });
                      await fs.writeFile(
                        file,
                        toMarkdown({
                          title,
                          description: String(payload.description ?? '').trim(),
                          tags: normalizeTags(payload.tags),
                          body: String(payload.body ?? ''),
                          order,
                        }),
                        'utf8',
                      );

                      return sendJson(res, 200, { ok: true, slug, file: `${CONTENT_DIR}/${slug}.md` });
                    } catch (error) {
                      const status = typeof error?.status === 'number' ? error.status : 500;
                      return sendJson(res, status, { error: error?.message ?? 'Could not save the page.' });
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
