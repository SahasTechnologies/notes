---
title: 'Welcome to the HSC Wiki'
description: 'How this wiki is organised, and how to add your first page in under a minute.'
tags:
  - start here
updated: 2026-12-07
order: 1
---

## What this is

A quiet place for study notes: subject summaries, formulas worth remembering, and the explanations
you keep re-deriving. Every page is a Markdown file, so the whole wiki is readable in a text editor
and versionable in Git.

## Finding your way around

- **The sidebar** lists every page in the order set by its `order` field. Press <kbd>/</kbd> to jump
  straight to the search box.
- **Search** filters that list as you type. It is a plain text match, so it stays quick however many
  pages you add.
- **On this page** — the contents list beside long pages.
- **Edit page** — the button at the top of every page opens it in the editor.

## Adding a page

1. Click **New page** in the sidebar, or go to `/new`.
2. Give it a title — the slug, which becomes the URL, fills itself in.
3. Write Markdown in the left pane and watch the preview update.
4. Press **Save page**, or <kbd>Ctrl</kbd> + <kbd>S</kbd> / <kbd>Cmd</kbd> + <kbd>S</kbd>.

The page is written to `src/content/wiki/<slug>.md` and appears in the sidebar straight away.

## A habit worth keeping

Write the summary last, not first. A good summary is the sentence you would say to a friend, and it
is also what the home page shows when you are deciding what to revise tonight.

## Where to go next

- [Writing guide](/wiki/writing-guide) — the Markdown and frontmatter this wiki understands.
- [Study notes template](/wiki/study-notes-template) — copy it whenever you start a new topic.
