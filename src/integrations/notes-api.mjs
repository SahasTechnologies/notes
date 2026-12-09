import { renderMarkdown } from './markdown-render.mjs';
import { configure, getNote, listPublishedNotes } from './neon-store.mjs';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

/** Public, read-only notes endpoint used by both production and `astro dev`. */
export async function handleNotesApi({ request, env }) {
  if (!env?.DATABASE_URL) {
    return json({ error: 'The notes database is not configured for this deployment.' }, 503);
  }

  if (request.method.toUpperCase() !== 'GET') {
    return json({ error: 'Method not allowed.' }, 405);
  }

  configure(env.DATABASE_URL);

  try {
    const slug = new URL(request.url).searchParams.get('slug');
    if (slug) {
      const note = await getNote(slug);
      if (!note || note.draft) return json({ error: 'That note does not exist.' }, 404);
      return json({
        note: {
          ...note,
          html: renderMarkdown(note.body),
        },
      });
    }

    const notes = await listPublishedNotes();
    return json({ notes, count: notes.length });
  } catch (error) {
    console.error('Neon notes query failed', error);
    return json({ error: 'Could not read the notes database.' }, 500);
  }
}
