import { neon } from '@neondatabase/serverless';

/**
 * The small Postgres mirror behind the wiki.
 *
 * Neon is the online copy of every note: the local editor still writes the
 * Markdown file (which is what the static site renders), and mirrors the same
 * note into Postgres after a successful save. The read-only Pages Function in
 * functions/api/notes.js serves that copy online.
 */

let client = null;
let databaseUrl = '';
let schemaPromise = null;

export function configure(nextUrl) {
  const value = String(nextUrl ?? '').trim();
  if (!value || value === databaseUrl) return;
  databaseUrl = value;
  client = neon(value);
  schemaPromise = null;
}

export const isConfigured = () => Boolean(client);

async function ensureSchema() {
  if (!client) throw new Error('DATABASE_URL is not configured.');

  if (!schemaPromise) {
    schemaPromise = (async () => {
      await client`
        CREATE TABLE IF NOT EXISTS notes (
          slug text PRIMARY KEY,
          title text NOT NULL,
          description text NOT NULL DEFAULT '',
          tags jsonb NOT NULL DEFAULT '[]'::jsonb,
          subject text,
          page text,
          section text,
          icon text NOT NULL DEFAULT 'FileText',
          body text NOT NULL DEFAULT '',
          updated date,
          sort_order integer NOT NULL DEFAULT 100,
          draft boolean NOT NULL DEFAULT false,
          synced_at timestamptz NOT NULL DEFAULT now()
        )
      `;
      await client`CREATE INDEX IF NOT EXISTS notes_page_idx ON notes (page)`;
      await client`CREATE INDEX IF NOT EXISTS notes_updated_idx ON notes (updated DESC NULLS LAST)`;
    })().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }

  await schemaPromise;
}

/** Insert or update one note. Safe to call on every autosave. */
export async function upsertNote(note) {
  await ensureSchema();

  const tags = JSON.stringify(Array.isArray(note.tags) ? note.tags : []);
  const order = Number.isFinite(Number(note.order)) ? Number(note.order) : 100;

  await client`
    INSERT INTO notes (
      slug, title, description, tags, subject, page, section, icon, body,
      updated, sort_order, draft, synced_at
    ) VALUES (
      ${note.slug}, ${note.title}, ${note.description ?? ''}, ${tags}::jsonb,
      ${note.subject ?? null}, ${note.page ?? null}, ${note.section ?? null},
      ${note.icon ?? 'FileText'}, ${note.body ?? ''}, ${note.updated ?? null},
      ${order}, ${Boolean(note.draft)}, now()
    )
    ON CONFLICT (slug) DO UPDATE SET
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      tags = EXCLUDED.tags,
      subject = EXCLUDED.subject,
      page = EXCLUDED.page,
      section = EXCLUDED.section,
      icon = EXCLUDED.icon,
      body = EXCLUDED.body,
      updated = EXCLUDED.updated,
      sort_order = EXCLUDED.sort_order,
      draft = EXCLUDED.draft,
      synced_at = now()
  `;
}

/** A drag between subheadings only needs this one column changed. */
export async function updateNoteSection(slug, section) {
  await ensureSchema();
  const rows = await client`
    UPDATE notes
    SET section = ${section || null}, synced_at = now()
    WHERE slug = ${slug}
    RETURNING slug
  `;
  return rows.length;
}

/** Remove mirror rows for notes that no longer exist locally. */
export async function pruneNotes(slugs) {
  await ensureSchema();
  const keep = Array.isArray(slugs)
    ? slugs.filter((slug) => typeof slug === 'string' && slug.length > 0)
    : [];

  const rows = keep.length
    ? await client`DELETE FROM notes WHERE slug <> ALL(${keep}) RETURNING slug`
    : await client`DELETE FROM notes RETURNING slug`;

  return rows.map((row) => row.slug);
}

/** Published notes, newest first. Used by the read-only API. */
export async function listPublishedNotes() {
  await ensureSchema();
  return client`
    SELECT slug, title, description, tags, subject, page, section, icon,
           body, to_char(updated, 'YYYY-MM-DD') AS updated, sort_order, synced_at
    FROM notes
    WHERE draft = false
    ORDER BY updated DESC NULLS LAST, title ASC
  `;
}
