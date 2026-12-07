import { configure, listPublishedNotes } from '../../src/integrations/neon-store.mjs';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

export async function onRequestGet({ env }) {
  if (!env.DATABASE_URL) {
    return json({ error: 'The notes database is not configured for this deployment.' }, 503);
  }

  configure(env.DATABASE_URL);

  try {
    const notes = await listPublishedNotes();
    return json({ notes, count: notes.length });
  } catch (error) {
    console.error('Neon notes query failed', error);
    return json({ error: 'Could not read the notes database.' }, 500);
  }
}
