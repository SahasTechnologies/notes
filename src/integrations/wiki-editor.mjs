import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { renderMarkdown } from './markdown-render.mjs';
import { configure, getNote, listPublishedNotes } from './neon-store.mjs';
import { handleWikiApi } from './wiki-api.mjs';

/**
 * Dev adapter for the public wiki API.
 *
 * Cloudflare Pages serves /api/wiki/* through functions/api/wiki/[[route]].js.
 * `astro dev` has no Pages Functions, so this Vite middleware forwards the same
 * requests to the same handler. Both write to Neon; no Markdown files are
 * written, and no editor endpoint is dev-only anymore.
 */

const MAX_BODY_BYTES = 1_000_000;

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('That is too large to save.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function toHeaders(source) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(source)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else if (value !== undefined) {
      headers.set(key, String(value));
    }
  }
  return headers;
}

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
                name: 'wiki-editor-api',
                apply: 'serve',
                configureServer(server) {
                  server.middlewares.use(async (req, res, next) => {
                    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

                    // Cloudflare Pages Functions provide /api/notes in production.
                    // Mirror the same read endpoint here so the note page's live
                    // refresh also works under `astro dev`.
                    if (url.pathname === '/api/notes') {
                      const env = loadEnv('development', root, '');
                      const databaseUrl = process.env.DATABASE_URL || env.DATABASE_URL || '';
                      const send = (body, status = 200) => {
                        res.statusCode = status;
                        res.setHeader('Content-Type', 'application/json; charset=utf-8');
                        res.setHeader('Cache-Control', 'no-store');
                        res.end(JSON.stringify(body));
                      };

                      if (!databaseUrl) {
                        return send({ error: 'The notes database is not configured for this deployment.' }, 503);
                      }
                      if ((req.method ?? 'GET').toUpperCase() !== 'GET') {
                        return send({ error: 'Method not allowed.' }, 405);
                      }

                      configure(databaseUrl);
                      try {
                        const slug = url.searchParams.get('slug');
                        if (slug) {
                          const note = await getNote(slug);
                          if (!note || note.draft) return send({ error: 'That note does not exist.' }, 404);
                          return send({ note: { ...note, html: renderMarkdown(note.body) } });
                        }

                        const notes = await listPublishedNotes();
                        return send({ notes, count: notes.length });
                      } catch (error) {
                        console.error('Notes API failed', error);
                        return send({ error: 'The notes could not be loaded. Try again.' }, 500);
                      }
                    }

                    if (!url.pathname.startsWith('/api/wiki/')) return next();

                    const env = loadEnv('development', root, '');
                    const databaseUrl = process.env.DATABASE_URL || env.DATABASE_URL || '';

                    try {
                      const method = (req.method ?? 'GET').toUpperCase();
                      const body = ['GET', 'HEAD'].includes(method) ? undefined : await readBody(req);
                      const request = new Request(url, {
                        method,
                        headers: toHeaders(req.headers),
                        body,
                      });

                      const response = await handleWikiApi({
                        request,
                        env: {
                          DATABASE_URL: databaseUrl,
                          DEPLOY_HOOK_URL: process.env.DEPLOY_HOOK_URL || env.DEPLOY_HOOK_URL || '',
                        },
                        pathname: url.pathname,
                      });

                      res.statusCode = response.status;
                      response.headers.forEach((value, key) => res.setHeader(key, value));
                      res.end(Buffer.from(await response.arrayBuffer()));
                    } catch (error) {
                      if (!res.headersSent) {
                        res.statusCode = 500;
                        res.setHeader('Content-Type', 'application/json; charset=utf-8');
                      }
                      res.end(JSON.stringify({ error: error?.message ?? 'Could not save that.' }));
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
