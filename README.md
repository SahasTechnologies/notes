# HSC Wiki

A small, good-looking wiki built with [Astro](https://astro.build). Pages are Markdown files, and
every page has an **Edit page** button: the editor previews as you type and saves straight back to
`src/content/wiki/`.

```bash
bun install
bun run dev      # http://localhost:4321
bun run build    # static site in dist/
```

## Adding a page

- **In the browser:** click **New page**, write, press **Save page** (or `Ctrl`/`Cmd` + `S`).
  The file is written to `src/content/wiki/<slug>.md` and the page is live immediately.
- **By hand:** add a Markdown file to `src/content/wiki/`. The file name is the URL:
  `calculus.md` becomes `/wiki/calculus`.

```md
---
title: 'Mathematics Advanced — Calculus'
description: 'Derivatives, integrals and the mistakes worth avoiding.'
tags:
  - mathematics
updated: 2026-12-07
order: 1
---

## The big idea

Write here.
```

| Field         | Required | Notes                                    |
| ------------- | -------- | ---------------------------------------- |
| `title`       | Yes      | Page heading and sidebar label.          |
| `description` | No       | Shown on the home page.                  |
| `tags`        | No       | Labels on the page and in the sidebar.   |
| `updated`     | No       | Date in the page header.                 |
| `order`       | No       | Sidebar position (lower comes first).    |
| `draft`       | No       | `true` keeps the page out of the build.  |

## How saving works

`src/integrations/wiki-editor.mjs` adds a dev-only `POST /api/wiki/save` endpoint to the Astro dev
server, writes the frontmatter for you, and preserves the page's `order` when you edit it. It is
disabled outside `astro dev`, so a static deploy is read-only: the editor then offers **Download .md**,
and you commit the file.

## Project structure

```
src/
  content.config.ts        wiki collection schema
  content/wiki/            the pages (Markdown)
  components/Sidebar.astro navigation, search
  components/WikiEditor.astro  editor, live preview, save
  integrations/wiki-editor.mjs dev save endpoint
  layouts/BaseLayout.astro shell, mobile nav, TOC column
  lib/                     collection queries, frontmatter helpers
  pages/index.astro        home
  pages/wiki/[...slug].astro  a page
  pages/new.astro          new page
  pages/edit/[...slug].astro  edit page
  styles/global.css        the theme
```

## Deploying

`bun run build` produces a static site in `dist/` — put it on any static host. Pages are read-only in
that build, so add them locally (or with the dev editor) and deploy again.
