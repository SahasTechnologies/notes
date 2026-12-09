import { neon } from '@neondatabase/serverless';

/**
 * The Postgres wiki.
 *
 * Neon is the source of truth for every note, subject and page. Vercel renders
 * the site from it on demand, and both the local editor and the deployed
 * endpoints write to it through this module.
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
        CREATE TABLE IF NOT EXISTS subjects (
          id text PRIMARY KEY,
          name text NOT NULL,
          color text NOT NULL DEFAULT 'blue',
          icon text NOT NULL DEFAULT 'BookOpen',
          sort_order integer NOT NULL DEFAULT 100,
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `;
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
      await client`
        CREATE TABLE IF NOT EXISTS pages (
          id text PRIMARY KEY,
          subject text NOT NULL,
          name text NOT NULL,
          icon text NOT NULL DEFAULT 'FileText',
          sections jsonb NOT NULL DEFAULT '[]'::jsonb,
          sort_order integer NOT NULL DEFAULT 100,
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `;
      await client`CREATE INDEX IF NOT EXISTS notes_page_idx ON notes (page)`;
      await client`CREATE INDEX IF NOT EXISTS notes_updated_idx ON notes (updated DESC NULLS LAST)`;
      await client`CREATE INDEX IF NOT EXISTS pages_subject_idx ON pages (subject)`;
    })().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }

  await schemaPromise;
}

const asNumber = (value, fallback = 100) =>
  Number.isFinite(Number(value)) ? Number(value) : fallback;

const parseSections = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/* ------------------------------------------------------------------ notes */

/** Insert or update one note. Safe to call on every autosave. */
export async function upsertNote(note) {
  await ensureSchema();

  const tags = JSON.stringify(Array.isArray(note.tags) ? note.tags : []);
  const order = asNumber(note.order);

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

/** One note, including its body, or null. */
export async function getNote(slug) {
  await ensureSchema();
  const rows = await client`
    SELECT slug, title, description, tags, subject, page, section, icon,
           body, to_char(updated, 'YYYY-MM-DD') AS updated, sort_order, draft,
           synced_at
    FROM notes
    WHERE slug = ${slug}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

/** Every note, including its body. Drafts are opt-in. */
export async function listNotes({ includeDrafts = false } = {}) {
  await ensureSchema();
  if (includeDrafts) {
    return client`
      SELECT slug, title, description, tags, subject, page, section, icon,
             body, to_char(updated, 'YYYY-MM-DD') AS updated, sort_order, draft,
             synced_at
      FROM notes
      ORDER BY sort_order ASC, title ASC
    `;
  }
  return client`
    SELECT slug, title, description, tags, subject, page, section, icon,
           body, to_char(updated, 'YYYY-MM-DD') AS updated, sort_order, draft,
           synced_at
    FROM notes
    WHERE draft = false
    ORDER BY sort_order ASC, title ASC
  `;
}

/** Published notes without their body, newest first. Used by the read API. */
export async function listPublishedNotes() {
  await ensureSchema();
  return client`
    SELECT slug, title, description, tags, subject, page, section, icon,
           to_char(updated, 'YYYY-MM-DD') AS updated, sort_order, synced_at
    FROM notes
    WHERE draft = false
    ORDER BY updated DESC NULLS LAST, title ASC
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

/** Remove rows for notes that no longer exist. Used by the one-time seed. */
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

/* --------------------------------------------------------------- subjects */

export async function listSubjects() {
  await ensureSchema();
  return client`
    SELECT id, name, color, icon, sort_order
    FROM subjects
    ORDER BY sort_order ASC, name ASC
  `;
}

export async function getSubject(id) {
  await ensureSchema();
  const rows = await client`
    SELECT id, name, color, icon, sort_order
    FROM subjects
    WHERE id = ${id}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function upsertSubject(subject) {
  await ensureSchema();
  const order = asNumber(subject.order);
  await client`
    INSERT INTO subjects (id, name, color, icon, sort_order, updated_at)
    VALUES (${subject.id}, ${subject.name}, ${subject.color ?? 'blue'}, ${subject.icon ?? 'BookOpen'}, ${order}, now())
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      color = EXCLUDED.color,
      icon = EXCLUDED.icon,
      sort_order = EXCLUDED.sort_order,
      updated_at = now()
  `;
}

export async function updateSubject(id, fields) {
  await ensureSchema();
  await client`
    UPDATE subjects
    SET name = ${fields.name}, color = ${fields.color}, icon = ${fields.icon}, updated_at = now()
    WHERE id = ${id}
  `;
}

/* ------------------------------------------------------------------ pages */

/** Normalise one page row into the shape the site uses. */
const toPage = (row) => ({
  id: row.id,
  subject: row.subject,
  name: row.name,
  icon: row.icon,
  sections: parseSections(row.sections),
  order: row.sort_order,
});

export async function listPages() {
  await ensureSchema();
  const rows = await client`
    SELECT id, subject, name, icon, sections, sort_order
    FROM pages
    ORDER BY sort_order ASC, name ASC
  `;
  return rows.map(toPage);
}

export async function getPage(id) {
  await ensureSchema();
  const rows = await client`
    SELECT id, subject, name, icon, sections, sort_order
    FROM pages
    WHERE id = ${id}
    LIMIT 1
  `;
  return rows[0] ? toPage(rows[0]) : null;
}

export async function upsertPage(page) {
  await ensureSchema();
  const sections = JSON.stringify(Array.isArray(page.sections) ? page.sections : []);
  const order = asNumber(page.order);
  await client`
    INSERT INTO pages (id, subject, name, icon, sections, sort_order, updated_at)
    VALUES (${page.id}, ${page.subject}, ${page.name}, ${page.icon ?? 'FileText'}, ${sections}::jsonb, ${order}, now())
    ON CONFLICT (id) DO UPDATE SET
      subject = EXCLUDED.subject,
      name = EXCLUDED.name,
      icon = EXCLUDED.icon,
      sections = EXCLUDED.sections,
      sort_order = EXCLUDED.sort_order,
      updated_at = now()
  `;
}

export async function updatePage(id, fields) {
  await ensureSchema();
  await client`
    UPDATE pages
    SET name = ${fields.name}, icon = ${fields.icon}, updated_at = now()
    WHERE id = ${id}
  `;
}

export async function updatePageSections(id, sections) {
  await ensureSchema();
  const value = JSON.stringify(Array.isArray(sections) ? sections : []);
  await client`
    UPDATE pages
    SET sections = ${value}::jsonb, updated_at = now()
    WHERE id = ${id}
  `;
}

/** Next integer to use for a new subject/page when the caller has no order. */
export async function nextOrder(table) {
  await ensureSchema();
  if (table === 'subjects') {
    const rows = await client`SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM subjects`;
    return rows[0]?.next ?? 1;
  }
  const rows = await client`SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM pages`;
  return rows[0]?.next ?? 1;
}
