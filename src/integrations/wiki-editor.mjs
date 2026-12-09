import { fileURLToPath } from 'node:url';
import { localEnvValue } from './load-local-env.mjs';
import { handleImageApi } from './image-api.mjs';
import { handleNotesApi } from './notes-api.mjs';
import { handleWikiApi } from './wiki-api.mjs';

/**
 * Dev adapter for the public wiki API.
 *
 * Vercel serves /api/wiki/* through the Astro endpoint. `astro dev` has no
 * production functions, so this Vite middleware forwards the same requests to
 * the same handler. Both write to Neon; no Markdown files are written, and no
 * editor endpoint is dev-only anymore.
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

                    // Mirror the production /api/notes endpoint under `astro dev`.
                    if (url.pathname === '/api/notes') {
                      const databaseUrl =
                        process.env.DATABASE_URL || localEnvValue('DATABASE_URL', root);
                      const response = await handleNotesApi({
                        request: new Request(url, {
                          method: req.method ?? 'GET',
                          headers: toHeaders(req.headers),
                        }),
                        env: { DATABASE_URL: databaseUrl },
                      });
                      res.statusCode = response.status;
                      response.headers.forEach((value, key) => res.setHeader(key, value));
                      res.end(Buffer.from(await response.arrayBuffer()));
                      return;
                    }

                    if (url.pathname === '/api/images/delete') {
                      try {
                        const databaseUrl =
                          process.env.DATABASE_URL || localEnvValue('DATABASE_URL', root);
                        const apiKey =
                          process.env.IMGPUSH_API_KEY || localEnvValue('IMGPUSH_API_KEY', root);
                        const method = (req.method ?? 'GET').toUpperCase();
                        const body = ['GET', 'HEAD'].includes(method) ? undefined : await readBody(req);
                        const response = await handleImageApi({
                          request: new Request(url, {
                            method,
                            headers: toHeaders(req.headers),
                            body,
                          }),
                          env: { DATABASE_URL: databaseUrl, IMGPUSH_API_KEY: apiKey },
                        });
                        res.statusCode = response.status;
                        response.headers.forEach((value, key) => res.setHeader(key, value));
                        res.end(Buffer.from(await response.arrayBuffer()));
                      } catch (error) {
                        if (!res.headersSent) {
                          res.statusCode = 500;
                          res.setHeader('Content-Type', 'application/json; charset=utf-8');
                        }
                        res.end(JSON.stringify({ error: error?.message ?? 'Could not delete that image.' }));
                      }
                      return;
                    }

                    if (!url.pathname.startsWith('/api/wiki/')) return next();

                    const databaseUrl =
                      process.env.DATABASE_URL || localEnvValue('DATABASE_URL', root);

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
                        env: { DATABASE_URL: databaseUrl },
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
