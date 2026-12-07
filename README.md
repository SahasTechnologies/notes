# HSC Wiki

A light, Notion-style wiki built with [Astro](https://astro.build). The home screen is a grid of
coloured subject cards, and every note is edited in place: click the title, the summary, the tags or
the page body and type. Changes are converted back to Markdown and written straight to the repo as
you go, so there is no separate editor screen.

```bash
bun install
bun run dev      # http://localhost:4321
bun run build    # static site in dist/
```

## Adding a subject

Click **Add subject** on the home screen (or the **+** beside *Library* in the sidebar), name it,
pick one of the eight colours, and press **Create subject**.

Subjects live in `src/content/subjects.json`:

```json
[{ "id": "psychology", "name": "Psychology", "color": "pink", "order": 1 }]
```

## Adding a note

- **In the browser:** **New page** → choose a subject → write → **Save page**
  (`Ctrl`/`Cmd` + `S`). The file lands in `src/content/wiki/<slug>.md` and the note appears under
  its subject immediately.
- **Editing:** open any note and click into it. The title, summary, tags, subject and prose are all
  editable in place. Type `/` on an empty line for the block menu (text, headings, bulleted and
  numbered lists, quote, code, divider) and keep typing to filter it; `↑`/`↓` and `Enter` work too.
  Select text to get the floating bold / italic / inline-code bar. Saves happen about a second after
  you stop typing (or on blur, or `Ctrl`/`Cmd` + `S`), and the page updates its own reading time and
  date.
- **By hand:** add a Markdown file to `src/content/wiki/`. The file name is the URL:
  `calculus.md` becomes `/wiki/calculus`.

```md
---
title: 'Differentiation rules'
description: 'The rules worth memorising, and when each one applies.'
tags:
  - calculus
subject: mathematics
updated: 2026-12-07
order: 1
---

## The big idea

Write here.
```

| Field         | Required | Notes                                        |
| ------------- | -------- | -------------------------------------------- |
| `title`       | Yes      | Note heading and sidebar label.              |
| `description` | No       | Shown under the title and on the home page.  |
| `tags`        | No       | Small labels under the title.                |
| `subject`     | No       | `id` from `subjects.json`.                   |
| `updated`     | No       | Date in the note header.                     |
| `order`       | No       | Ordering within a subject.                   |
| `draft`       | No       | `true` keeps the note out of the build.      |

## How saving works

`src/integrations/wiki-editor.mjs` adds two dev-only endpoints to the Astro dev server:

- `POST /api/wiki/save` — writes a note's Markdown and frontmatter, keeping its existing `order`.
- `POST /api/wiki/subject` — appends a subject to `subjects.json`.

They exist only under `astro dev`. The note page checks `import.meta.env.DEV`: in development the
content is editable and autosaves, and in a static build the same page renders read-only (the editor
script is not even included in the bundle).

## Project structure

```
src/
  content.config.ts             notes + subjects collections
  content/wiki/                 the notes (Markdown)
  content/subjects.json         subjects and their colours
  components/Sidebar.astro      library, note tree, search
  components/WikiEditor.astro   the new-page editor
  integrations/wiki-editor.mjs  dev save endpoints
  layouts/BaseLayout.astro      framed app shell
  lib/                          collection queries, palette, frontmatter
  pages/index.astro             subject grid + recent notes
  pages/subjects/[slug].astro   one subject
  pages/subjects/new.astro      add a subject
  pages/wiki/[...slug].astro    a note, and its in-place editor
  pages/new.astro               new note
  scripts/note-editor.ts        inline editing, Markdown round-trip, autosave
  styles/global.css             the theme
```

## Deploying

`bun run build` produces a static site in `dist/` — put it on any static host. Notes are read-only in
that build, so add them locally (with the dev editor) and deploy again. The live copy is on
Cloudflare Pages at <https://hsc.shimpi.dev>.
