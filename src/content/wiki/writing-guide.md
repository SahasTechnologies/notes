---
title: 'Writing guide'
description: 'The Markdown and frontmatter this wiki understands, plus a few notes on structure.'
tags:
  - meta
subject: study-skills
updated: 2026-12-07
order: 2
---

## Frontmatter

Every note opens with a small block between `---` fences. The editor writes this for you, but it is
worth knowing what it does.

```yaml
---
title: 'Mathematics — Calculus'
description: 'Derivatives, integrals and the mistakes worth avoiding.'
tags:
  - formulas
subject: mathematics
updated: 2026-12-07
order: 1
---
```

| Field         | Required | What it does                                          |
| ------------- | -------- | ----------------------------------------------------- |
| `title`       | Yes      | The note heading and the label in the sidebar.        |
| `description` | No       | One line, shown under the title and on the home page. |
| `tags`        | No       | Small labels under the title.                         |
| `subject`     | No       | Which coloured folder the note lives in.              |
| `updated`     | No       | The date shown in the note header.                    |
| `order`       | No       | Sorting within a subject. Lower numbers come first.   |
| `draft`       | No       | `true` hides the note from the site and sidebar.      |

## Markdown at a glance

- `**bold**`, `_italic_`, `~~struck through~~`
- `[link text](/wiki/getting-started)`
- `- a list` and `1. a numbered list`
- `> a quote` for the line you want to remember
- `` `inline code` `` and fenced blocks for anything you would type into a calculator
- `## Heading` for a new section

```js
const mark = 91;
const band = mark >= 90 ? 'Band 6' : 'Keep going';
```

## Structure that reads well

A note that gets reread has the same shape every time:

1. **The big idea** in two or three sentences.
2. **Definitions** in the words you would use out loud.
3. **A worked example** with the steps numbered.
4. **Common mistakes** — the ones you have actually made.
5. **Check yourself** — three questions with no answers visible.

The [study notes template](/wiki/study-notes-template) is that shape, ready to copy.

## Linking between notes

Link with the full path, not a relative file name:

```md
See [the writing guide](/wiki/writing-guide) for the details.
```

## Keeping notes tidy

- One topic per note. If two `##` sections never mention each other, it is two notes.
- Put the summary in your own words. Copied sentences are the ones you skip when revising.
- Update the note instead of adding a second one. The **Edit** button is right there.
