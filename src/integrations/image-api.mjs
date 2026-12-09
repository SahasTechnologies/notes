import { configure, listNotes } from './neon-store.mjs';

const IMAGE_HOST = 'imgpush.shimpi.dev';
const MAX_BODY_BYTES = 8_000;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

const string = (value) => String(value ?? '').trim();

/**
 * Delete one image from imgpush after the editor has removed it from a note.
 * The imgpush API key stays on the server; the browser never receives it.
 */
export async function handleImageApi({ request, env }) {
  if (request.method.toUpperCase() !== 'POST') {
    return json({ error: 'Method not allowed.' }, 405);
  }

  // This is a destructive endpoint. Browsers mark their own POSTs as
  // same-origin; refuse a cross-site form or a bare request from another site.
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  let sameOrigin = false;
  if (origin) {
    try {
      sameOrigin = new URL(origin).origin === new URL(request.url).origin;
    } catch {
      sameOrigin = false;
    }
  }
  if (!sameOrigin && site !== 'same-origin') {
    return json({ error: 'Only the notes site can delete images.' }, 403);
  }

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return json({ error: 'That request is too large.' }, 413);

  let payload;
  try {
    payload = JSON.parse(text || '{}');
  } catch {
    return json({ error: 'Invalid JSON body.' }, 400);
  }

  let url;
  try {
    url = new URL(string(payload.url));
  } catch {
    return json({ error: 'That image URL is not valid.' }, 400);
  }

  if (url.protocol !== 'https:' || url.hostname !== IMAGE_HOST) {
    return json({ error: 'Only images from the note image host can be deleted.' }, 400);
  }

  let filename;
  try {
    filename = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  } catch {
    return json({ error: 'That image URL is not valid.' }, 400);
  }

  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(filename)) {
    return json({ error: 'That image name is not valid.' }, 400);
  }

  const apiKey = string(env?.IMGPUSH_API_KEY);
  if (!apiKey) {
    return json({ error: 'Image deletion is not configured.' }, 503);
  }

  if (!env?.DATABASE_URL) {
    return json({ error: 'The notes database is not configured.' }, 503);
  }

  configure(env.DATABASE_URL);

  // Do not remove an image that another note still shows. This also protects
  // images that were never part of a note from a stray delete request.
  const canonical = `${url.origin}/${filename}`;
  const notes = await listNotes({ includeDrafts: true });
  if (notes.some((note) => String(note.body ?? '').includes(canonical))) {
    return json({ ok: false, skipped: 'still-used' }, 409);
  }

  const response = await fetch(canonical, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${apiKey}` },
  });

  if (response.status === 404) return json({ ok: true, alreadyGone: true });
  if (!response.ok) {
    console.error('imgpush delete failed', response.status, await response.text().catch(() => ''));
    return json({ error: 'The image host could not delete that image.' }, 502);
  }

  return json({ ok: true });
}
