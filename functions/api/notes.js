import { renderMarkdown } from '../../src/integrations/markdown-render.mjs';
import { configure, getNote, listPublishedNotes } from '../../src/integrations/neon-store.mjs';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

export async function onRequestGet({ request, env }) {
  if (!env.DATABASE_URL) {
    return json({ error: 'The notes database is not configured for this deployment.' }, 503);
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
