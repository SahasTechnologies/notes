# notes

A light, Notion-style study wiki built with [Astro](https://astro.build). The home screen is a
grid of coloured subject cards; every note is edited in place. Changes are converted back to
Markdown and written to the repo, and are mirrored to Postgres on Neon when it is configured.

```bash
bun install
bun run dev      # http://localhost:4321
bun run build    # static site in dist/
```

## Adding subjects, pages and notes

- **Add subject** on the home screen, or the **+** beside *Library* in the sidebar.
- **Add page** inside a subject creates a page (a subtopic such as “Algebra” or “Cells”).
- **New note** inside a page writes a note there. Notes can also sit directly in a subject.
- **Edit** on a note turns its title and body into an in-place editor. Type `/` on an empty line
  for the block menu, and use the floating bar to format a selection. Saves happen about a second
  after you stop typing, on blur, or with `Ctrl`/`Cmd` + `S`.
- **Subheadings** group the notes inside a page. Add one with **Add subheading**, then drag a note
  row into another group to move it. The section is stored in the note's `section` frontmatter.
- **By hand:** add a Markdown file to `src/content/wiki/`. The file name is the URL:
  `calculus.md` becomes `/wiki/calculus`.
- **On the live site:** the editor is local-only, so **Edit on GitHub** opens the note's
  Markdown in GitHub, **New note** builds a fresh note and hands it to GitHub, and **Add subject**
  opens `subjects.json`. Commit there and the Pages build updates the site.

```md
---
title: 'Differentiation rules'
subject: mathematics
page: mathematics/calculus
section: basics
icon: Sigma
updated: 2026-12-07
order: 1
---

## The big idea

Write here.
```

| Field     | Required | Notes                                                    |
| --------- | -------- | -------------------------------------------------------- |
| `title`   | Yes      | Note heading and sidebar label.                          |
| `subject` | No       | `id` from `subjects.json`.                               |
| `page`    | No       | Page id, e.g. `mathematics/calculus`.                    |
| `section` | No       | Subheading id inside that page.                          |
| `icon`    | No       | Any Lucide icon name.                                    |
| `updated` | No       | Date in the note header.                                 |
| `order`   | No       | Ordering within a subject or page.                       |
| `draft`   | No       | `true` keeps the note out of the build.                  |

`description` and `tags` can still exist in old frontmatter; the current UI neither shows nor edits
them, and an in-place save preserves them.

## How saving works

`src/integrations/wiki-editor.mjs` adds dev-only endpoints to the Astro dev server:

- `POST /api/wiki/save` — writes a note's Markdown and frontmatter, keeping its existing `order`,
  `description`, `tags`, `section` and other unowned scalar fields.
- `POST /api/wiki/subject` / `POST /api/wiki/page` — append or update a subject or page.
- `POST /api/wiki/section` — appends a subheading to a page in `pages.json`.
- `POST /api/wiki/move` — changes a note's `section` when it is dragged.

They exist only under `astro dev`. The note page checks `import.meta.env.DEV`: in development the
content is editable and autosaves, and in a static build the same page renders read-only.

### Neon

Notes are mirrored to a `notes` table in Postgres on Neon after a successful local save or section
move. The local Markdown file stays the source of truth for the static site.

```bash
neon deploy                     # writes DATABASE_URL to .env.local
npm run neon:seed               # upload the tracked notes
npm run neon:status             # row count + most recently synced
npm run neon:check-api          # exercise functions/api/notes.js
```

`functions/api/notes.js` is a read-only Pages Function at `/api/notes`. It needs a `DATABASE_URL`
environment variable on the Cloudflare Pages project (`notes`); without it the endpoint returns 503.
The production site is still a static read-only copy, so editing from another device is not enabled
yet. Only tracked notes are seeded, and untracked notes are excluded from `npm run build` so a local
private note cannot be published by uploading `dist/` by hand.

Run the Cloudflare CLI through npx: `npx wrangler pages secret put DATABASE_URL --project-name notes`.

## Project structure

```
functions/api/notes.js          read-only Neon API for Cloudflare Pages
scripts/                        Neon seed/status/delete/API proofs
src/
  content.config.ts             notes + subjects collections
  content/wiki/                 the notes (Markdown)
  content/subjects.json         subjects and their colours
  content/pages.json            pages and their subheadings
  components/Sidebar.astro      library, note tree, search
  components/WikiEditor.astro   the new-note editor
  integrations/wiki-editor.mjs  dev save/move/section endpoints
  integrations/neon-store.mjs   Postgres schema and upserts
  layouts/BaseLayout.astro      framed app shell
  lib/                          collection queries, palette, frontmatter
  pages/index.astro             subject grid
  pages/subjects/               subjects, pages and their notes
  pages/wiki/[...slug].astro    a note, and its in-place editor
  scripts/note-editor.ts        inline editing, Markdown round-trip, autosave
  styles/global.css             the theme
```

## Deploying

`bun run build` produces a static site in `dist/`. The source is
[`SahasTechnologies/notes`](https://github.com/SahasTechnologies/notes); pushes to `main` build on
Cloudflare Pages at <https://notes.shimpi.dev>. Add `DATABASE_URL` in the Pages project settings to
activate the read-only `/api/notes` endpoint; note editing remains local.
