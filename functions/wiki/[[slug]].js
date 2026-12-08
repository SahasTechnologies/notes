import { configure, getNote } from '../../src/integrations/neon-store.mjs';

/**
 * Note routes are the only pages that change without a deployment (the
 * in-page editor refreshes them from Neon). Serving them through a Function
 * keeps a removed note from lingering in a long-lived HTML cache: a slug that
 * is no longer in the database returns a fresh 404 even when an older
 * deployment's HTML is still present in the edge asset cache.
 */
export async function onRequest({ request, env }) {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('Method not allowed.', {
      status: 405,
      headers: {
        allow: 'GET, HEAD',
        'cache-control': 'no-store',
      },
    });
  }

  let slug = '';
  try {
    slug = decodeURIComponent(new URL(request.url).pathname.replace(/^\/wiki\/?/, '').replace(/\/$/, ''));
  } catch {
    return notFound();
  }
  if (!slug || !env.DATABASE_URL) return notFound();

  configure(env.DATABASE_URL);

  let note;
  try {
    note = await getNote(slug);
  } catch {
    return new Response('The notes database is unavailable.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  if (!note || note.draft) return notFound();

  const asset = await env.ASSETS.fetch(request);
  if (asset.status === 404) return notFound();

  const headers = new Headers(asset.headers);
  headers.set('cache-control', 'no-store');
  return new Response(asset.body, {
    status: asset.status,
    statusText: asset.statusText,
    headers,
  });
}

function notFound() {
  return new Response(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Note not found · notes</title><style>body{font-family:system-ui,sans-serif;max-width:36rem;margin:12vh auto;padding:0 1.5rem;line-height:1.6;color:#333}a{color:#0b6bcb}</style></head><body><h1>Note not found</h1><p>This note no longer exists.</p><p><a href="/">Back to subjects</a></p></body></html>',
    {
      status: 404,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      },
    },
  );
}
