# HSC Wiki

A light, Notion-style wiki built with [Astro](https://astro.build). The home screen is a grid of
coloured subject cards; every note has an **Edit** button that opens a Notion-like editor with a live
Markdown preview, and saving writes the file straight back to the repo.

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

They exist only under `astro dev`, so a static deploy is read-only: the editor then offers
**Download .md** and tells you where to put the file.

## Project structure

```
src/
  content.config.ts             notes + subjects collections
  content/wiki/                 the notes (Markdown)
  content/subjects.json         subjects and their colours
  components/Sidebar.astro      library, note tree, search
  components/WikiEditor.astro   editor, live preview, save
  integrations/wiki-editor.mjs  dev save endpoints
  layouts/BaseLayout.astro      framed app shell
  lib/                          collection queries, palette, frontmatter
  pages/index.astro             subject grid + recent notes
  pages/subjects/[slug].astro   one subject
  pages/subjects/new.astro      add a subject
  pages/wiki/[...slug].astro    a note
  pages/new.astro               new note
  pages/edit/[...slug].astro    edit note
  styles/global.css             the theme
```

## Deploying

`bun run build` produces a static site in `dist/` — put it on any static host. Notes are read-only in
that build, so add them locally (or with the dev editor) and deploy again.
