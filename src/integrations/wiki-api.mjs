import { DOWNLOAD_FORMATS, contentTypes, exportDocument } from './document-export.mjs';
import { renderMarkdown } from './markdown-render.mjs';
import { mergeText, mergeTitle } from '../lib/text-merge.mjs';
import {
  configure,
  getNote,
  getPage,
  getSubject,
  listNotes,
  listPages,
  listSubjects,
  nextOrder,
  updateNoteSection,
  updatePage,
  updatePageSections,
  updateSubject,
  upsertNote,
  upsertPage,
  upsertSubject,
} from './neon-store.mjs';

/**
 * Public wiki API.
 *
 * There is deliberately no login: the notes are public and anyone may edit
 * them. The browser sends JSON to the same origin; the deployed Vercel
 * endpoint and the local Astro middleware both call this module, so there is
 * one write path whether you are on localhost or notes.shimpi.dev.
 */

const COLORS = new Set([
  'pink', 'rose', 'red', 'coral', 'orange', 'amber', 'yellow', 'lime',
  'green', 'mint', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'purple',
  'slate', 'brown',
]);

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_BODY_BYTES = 1_000_000;
const MAX_TITLE = 200;
const MAX_NAME = 80;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

const bad = (message, status = 400) => json({ error: message }, status);

const string = (value) => String(value ?? '').trim();

const slugify = (value) =>
  string(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

const iconName = (value, fallback = 'FileText') => {
  const raw = string(value);
  return /^[A-Za-z][A-Za-z0-9]*$/.test(raw) ? raw : fallback;
};

const tags = (value) => {
  const list = Array.isArray(value) ? value : String(value ?? '').split(',');
  return [...new Set(list.map((tag) => string(tag)).filter(Boolean))].slice(0, 30);
};

const today = () => {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

async function readBody(request) {
  const contentType = String(request.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw Object.assign(new Error('Send JSON with Content-Type: application/json.'), { status: 415 });
  }

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    throw Object.assign(new Error('That is too large to save.'), { status: 413 });
  }

  try {
    const parsed = JSON.parse(text || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    throw Object.assign(new Error('Invalid JSON body.'), { status: 400 });
  }
}

function pageIdFrom(value) {
  const id = string(value);
  const segments = id.split('/').filter(Boolean);
  if (segments.length !== 2 || !segments.every((segment) => SLUG.test(segment))) return '';
  return segments.join('/');
}

async function saveNote(payload) {
  let title = string(payload.title).slice(0, MAX_TITLE);
  if (!title) throw Object.assign(new Error('A title is required.'), { status: 400 });

  const requested = string(payload.slug);
  const segments = requested.split('/').filter(Boolean);
  const nested = segments.length > 1 && segments.every((segment) => SLUG.test(segment));
  const slug = nested ? segments.join('/') : slugify(requested || title);

  if (!nested && (!SLUG.test(slug) || (requested && !SLUG.test(requested)))) {
    throw Object.assign(
      new Error('The slug may only use lowercase letters, numbers and hyphens.'),
      { status: 400 },
    );
  }

  const pageId = pageIdFrom(payload.page);
  let subject = string(payload.subject);
  if (pageId) {
    const page = await getPage(pageId);
    if (!page) throw Object.assign(new Error('That page does not exist yet.'), { status: 400 });
    subject = page.subject;
  }

  if (subject) {
    if (!SLUG.test(subject)) throw Object.assign(new Error('That subject is not valid.'), { status: 400 });
    const entry = await getSubject(subject);
    if (!entry) throw Object.assign(new Error('That subject does not exist yet.'), { status: 400 });
  }

  const existing = await getNote(slug);
  const overwrite = payload.overwrite === true;
  if (existing && !overwrite) {
    throw Object.assign(
      new Error('A note with that slug already exists. Open it and use Edit instead.'),
      { status: 409 },
    );
  }

  let body = String(payload.body ?? '');

  // Do not let an old edit pane overwrite a newer save. The client sends the
  // version it loaded; a mismatch means another tab (or person) saved first.
  // When that happens, merge both sets of edits instead of choosing a side.
  const baseSyncedAt = string(payload.baseSyncedAt);
  let merged = false;
  if (existing && baseSyncedAt) {
    const current = existing.synced_at ? new Date(existing.synced_at).getTime() : NaN;
    const base = new Date(baseSyncedAt).getTime();
    if (Number.isFinite(current) && Number.isFinite(base) && current !== base) {
      const baseBody = String(payload.baseBody ?? '');
      const baseTitle = String(payload.baseTitle ?? '');
      if (!baseBody) {
        throw Object.assign(
          new Error('This note changed elsewhere. Reload the latest version before saving.'),
          { status: 409, code: 'conflict' },
        );
      }

      const bodyMerge = mergeText(baseBody, body, existing.body ?? '');
      const titleMerge = mergeTitle(baseTitle, title, existing.title ?? '');
      if (bodyMerge.conflict || titleMerge.conflict) {
        throw Object.assign(
          new Error('This note changed in the same place elsewhere. Your text was not saved.'),
          { status: 409, code: 'conflict' },
        );
      }

      body = bodyMerge.text;
      title = titleMerge.title;
      merged = true;
    }
  }

  if (body.length > MAX_BODY_BYTES) {
    throw Object.assign(new Error('That note is too large to save.'), { status: 413 });
  }

  const section = string(payload.section ?? existing?.section ?? '').slice(0, 80);
  const description =
    payload.description === undefined
      ? existing?.description ?? ''
      : string(payload.description).slice(0, 500);
  const noteTags =
    payload.tags === undefined
      ? Array.isArray(existing?.tags)
        ? existing.tags
        : []
      : tags(payload.tags);
  const order = existing?.sort_order ?? 100;
  const updated = today();

  await upsertNote({
    slug,
    title,
    description,
    tags: noteTags,
    subject: subject || null,
    page: pageId || null,
    section: section || null,
    icon: iconName(payload.icon, existing?.icon ?? 'FileText'),
    body,
    updated,
    order,
    draft: Boolean(existing?.draft),
  });

  const saved = await getNote(slug);
  return {
    ok: true,
    slug,
    updated: saved?.updated ?? updated,
    synced_at: saved?.synced_at ?? null,
    ...(merged
      ? {
          merged: true,
          title: saved?.title ?? title,
          body: saved?.body ?? body,
          html: renderMarkdown(saved?.body ?? body),
        }
      : { merged: false }),
  };
}

async function createSubject(payload) {
  const name = string(payload.name).slice(0, MAX_NAME);
  const color = string(payload.color) || 'blue';
  const icon = iconName(payload.icon, 'BookOpen');

  if (!name) throw Object.assign(new Error('A subject name is required.'), { status: 400 });
  if (!COLORS.has(color)) throw Object.assign(new Error('Pick one of the subject colours.'), { status: 400 });

  const id = slugify(name);
  if (!SLUG.test(id)) {
    throw Object.assign(new Error('That name needs at least one letter or number.'), { status: 400 });
  }
  if (id === 'new') {
    throw Object.assign(new Error('“new” is a reserved subject name.'), { status: 400 });
  }
  if (await getSubject(id)) {
    throw Object.assign(new Error(`A subject called “${name}” already exists.`), { status: 409 });
  }

  const order = await nextOrder('subjects');
  await upsertSubject({ id, name, color, icon, order });
  return { ok: true, id, name, color, icon };
}

async function editSubject(payload) {
  const id = string(payload.id);
  const name = string(payload.name).slice(0, MAX_NAME);
  const color = string(payload.color) || 'blue';
  const icon = iconName(payload.icon, 'BookOpen');

  if (!name) throw Object.assign(new Error('A subject name is required.'), { status: 400 });
  if (!COLORS.has(color)) throw Object.assign(new Error('Pick one of the subject colours.'), { status: 400 });

  const existing = await getSubject(id);
  if (!existing) throw Object.assign(new Error('That subject does not exist.'), { status: 404 });

  await updateSubject(id, { name, color, icon });
  return { ok: true, id, name, color, icon };
}

async function createPage(payload) {
  const subject = string(payload.subject);
  const name = string(payload.name).slice(0, MAX_NAME);
  const icon = iconName(payload.icon, 'FileText');

  if (!name) throw Object.assign(new Error('A page needs a name.'), { status: 400 });
  if (!slugify(name)) {
    throw Object.assign(new Error('That name needs at least one letter or number.'), { status: 400 });
  }
  if (['new', 'edit', 'new-note'].includes(slugify(name))) {
    throw Object.assign(new Error('“new” and “edit” are reserved page names.'), { status: 400 });
  }
  if (!(await getSubject(subject))) {
    throw Object.assign(new Error('That subject does not exist yet.'), { status: 400 });
  }

  const slug = slugify(name);
  const id = `${subject}/${slug}`;
  if (await getPage(id)) {
    throw Object.assign(new Error(`A page called “${name}” already exists here.`), { status: 409 });
  }

  const order = await nextOrder('pages');
  await upsertPage({ id, subject, name, icon, sections: [], order });
  return { ok: true, id, slug, name, icon };
}

async function editPage(payload) {
  const id = pageIdFrom(payload.id);
  const name = string(payload.name).slice(0, MAX_NAME);
  const icon = iconName(payload.icon, 'FileText');

  if (!name) throw Object.assign(new Error('A page needs a name.'), { status: 400 });
  const existing = await getPage(id);
  if (!existing) throw Object.assign(new Error('That page does not exist.'), { status: 404 });

  await updatePage(id, { name, icon });
  return { ok: true, id, name, icon };
}

async function addSection(payload) {
  const pageId = pageIdFrom(payload.pageId);
  const name = string(payload.name).replace(/\s+/g, ' ').slice(0, MAX_NAME);
  if (!name) throw Object.assign(new Error('A subheading needs a name.'), { status: 400 });

  const page = await getPage(pageId);
  if (!page) throw Object.assign(new Error('That page does not exist.'), { status: 404 });

  const sections = page.sections;
  if (sections.some((section) => section.name.toLowerCase() === name.toLowerCase())) {
    throw Object.assign(new Error(`“${name}” is already a subheading here.`), { status: 409 });
  }

  const base = slugify(name) || 'section';
  let id = base;
  let suffix = 2;
  while (sections.some((section) => section.id === id)) {
    id = `${base}-${suffix}`;
    suffix += 1;
  }

  await updatePageSections(pageId, [...sections, { id, name }]);
  return { ok: true, id, name };
}

async function moveNote(payload) {
  const slug = string(payload.slug);
  const pageId = pageIdFrom(payload.pageId);
  const section = string(payload.section);

  if (!slug || !slug.split('/').every((part) => SLUG.test(part))) {
    throw Object.assign(new Error('That note slug is not valid.'), { status: 400 });
  }

  const page = await getPage(pageId);
  if (!page) throw Object.assign(new Error('That page does not exist.'), { status: 404 });
  if (section && !page.sections.some((entry) => entry.id === section)) {
    throw Object.assign(new Error('That subheading does not exist in this page.'), { status: 400 });
  }

  const note = await getNote(slug);
  if (!note) throw Object.assign(new Error('That note does not exist.'), { status: 404 });
  if (note.page !== pageId) {
    throw Object.assign(new Error('That note is not in this page.'), { status: 409 });
  }

  await updateNoteSection(slug, section || null);
  return { ok: true, slug, section };
}

async function data() {
  const [subjects, pages, notes] = await Promise.all([
    listSubjects(),
    listPages(),
    listNotes(),
  ]);
  return { ok: true, subjects, pages, notes };
}

const downloadFormat = (value) => {
  const format = string(value).toLowerCase() || 'md';
  return DOWNLOAD_FORMATS.has(format) ? format : '';
};

const downloadFilename = (value) =>
  string(value)
    .replace(/\//g, '-')
    .replace(/\.(md|pdf|docx)$/i, '')
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/^-+|-+$/g, '') || 'note';

async function downloadResponse(markdown, format, filename) {
  const data = await exportDocument(markdown, format);
  return new Response(data, {
    headers: {
      'content-type': contentTypes[format],
      'content-disposition': `attachment; filename="${downloadFilename(filename)}.${format}"`,
      'cache-control': 'no-store',
    },
  });
}

function downloadNote(note, format) {
  const title = string(note.title).replace(/\s+/g, ' ') || 'Untitled';
  const body = String(note.body ?? '').replace(/\r\n/g, '\n').trim();
  return downloadResponse(`# ${title}\n\n${body}\n`, format, note.slug);
}

export async function handleWikiApi({ request, env, pathname }) {
  if (!env?.DATABASE_URL) {
    return json({ error: 'The wiki database is not configured for this deployment.' }, 503);
  }

  configure(env.DATABASE_URL);

  const path = String(pathname ?? new URL(request.url).pathname).replace(/^\/api\/wiki\/?/, '').replace(/\/$/, '');
  const method = request.method.toUpperCase();

  try {
    if (path === 'data' && method === 'GET') {
      return json(await data());
    }

    if (path === 'download') {
      if (method === 'GET') {
        const url = new URL(request.url);
        const format = downloadFormat(url.searchParams.get('format'));
        if (!format) return bad('Choose PDF, DOCX or MD.', 400);

        const slug = string(url.searchParams.get('slug'));
        if (!slug) return bad('A note slug is required.', 400);

        const note = await getNote(slug);
        if (!note || note.draft) return bad('That note does not exist.', 404);
        return downloadNote(note, format);
      }

      if (method === 'POST') {
        const payload = await readBody(request);
        const format = downloadFormat(payload.format);
        if (!format) return bad('Choose PDF, DOCX or MD.', 400);

        const markdown = String(payload.markdown ?? '');
        if (!markdown.trim()) return bad('There is nothing to download.', 400);
        if (markdown.length > MAX_BODY_BYTES) return bad('That note is too large to download.', 413);

        return downloadResponse(markdown, format, payload.filename || 'note');
      }

      return bad('Method not allowed.', 405);
    }

    if (method === 'GET') return bad('Method not allowed.', 405);

    if (path === 'save' && method === 'POST') {
      return json(await saveNote(await readBody(request)));
    }

    if (path === 'subject') {
      if (method === 'POST') return json(await createSubject(await readBody(request)));
      if (method === 'PUT') return json(await editSubject(await readBody(request)));
      return bad('Method not allowed.', 405);
    }

    if (path === 'page') {
      if (method === 'POST') return json(await createPage(await readBody(request)));
      if (method === 'PUT') return json(await editPage(await readBody(request)));
      return bad('Method not allowed.', 405);
    }

    if (path === 'section' && method === 'POST') {
      return json(await addSection(await readBody(request)));
    }

    if (path === 'move' && method === 'POST') {
      return json(await moveNote(await readBody(request)));
    }

    return json({ error: 'Not found.' }, 404);
  } catch (error) {
    const status = typeof error?.status === 'number' ? error.status : 500;
    if (status >= 500) console.error('Wiki API failed', error);
    return json(
      {
        error:
          status >= 500
            ? 'The wiki could not complete that request. Try again.'
            : error?.message ?? 'Could not save that.',
        ...(error?.code ? { code: error.code } : {}),
      },
      status,
    );
  }
}
