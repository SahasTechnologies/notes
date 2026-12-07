---
title: 'Writing guide'
description: 'The Markdown and frontmatter this wiki understands, plus a few notes on structure.'
tags:
  - meta
updated: 2026-12-07
order: 2
---

## Frontmatter

Every page opens with a small block between `---` fences. The editor writes this for you, but it is
worth knowing what it does.

```yaml
---
title: 'Mathematics Advanced — Calculus'
description: 'Derivatives, integrals and the mistakes worth avoiding.'
tags:
  - mathematics
  - revision
updated: 2026-12-07
order: 1
---
```

| Field         | Required | What it does                                          |
| ------------- | -------- | ----------------------------------------------------- |
| `title`       | Yes      | The page heading and the label in the sidebar.        |
| `description` | No       | One line, shown on the home page and under the title. |
| `tags`        | No       | Small labels on the page and under the sidebar title. |
| `updated`     | No       | The date shown in the page header.                    |
| `order`       | No       | Position in the sidebar. Lower numbers come first.    |
| `draft`       | No       | `true` hides the page from the site and the sidebar.  |

## Markdown at a glance

- `**bold**`, `_italic_`, `~~struck through~~`
- `[link text](/wiki/getting-started)`
- `- a list` and `1. a numbered list`
- `> a quote` for the line you want to remember
- `` `inline code` `` and fenced blocks for anything you would type into a calculator
- `## Heading` — headings also build the contents list on the right

```js
const mark = 91;
const band = mark >= 90 ? 'Band 6' : 'Keep going';
```

## Structure that reads well

A page that gets reread has the same shape every time:

1. **The big idea** in two or three sentences.
2. **Definitions** in the words you would use out loud.
3. **A worked example** with the steps numbered.
4. **Common mistakes** — the ones you have actually made.
5. **Check yourself** — three questions with no answers visible.

The [study notes template](/wiki/study-notes-template) is that shape, ready to copy.

## Links between pages

Link with the full path, not a relative file name:

```md
See [the writing guide](/wiki/writing-guide) for the details.
```

## Keeping pages tidy

- One topic per page. If a page has two `##` sections that never mention each other, it is two pages.
- Put the summary in your own words. Copied sentences are the ones you skip when revising.
- Update the page instead of adding a second one. The **Edit page** button is right there.
