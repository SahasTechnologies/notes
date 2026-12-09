# notes

A light, Notion-style study wiki built with [Astro](https://astro.build) and
[Neon](https://neon.tech). The home screen is a grid of coloured subjects; every
note, subject and page lives in Postgres, and the site is edited in the browser
without a login.

```bash
bun install
bun run dev      # http://localhost:4321
bun run build    # Vercel Build Output in .vercel/output/
```

`.env.local` must contain `DATABASE_URL` (run `neon deploy` to create it). The
same database is used by the local editor and the deployed Vercel functions.

## Editing

The notes are public, so writing is public: there is no account, password or
GitHub login.

- **Edit** on a note turns its title and body into an in-place editor. Type `/`
  on an empty line for the block menu, and use the floating bar to format a
  selection. Saves happen about a second after you stop typing, on blur, or with
  `Ctrl`/`Cmd` + `S`.
- **Add subject** on the home screen creates a coloured subject.
- **Add page** inside a subject creates a subtopic, and **New note** writes a
  note there. Every subject also has its own **New note** button, so a subject
  with no pages is not a dead end.
- **Add subheading** groups notes inside a page; drag a note row into another
  group to move it.

Every save goes to Neon. There are no note Markdown files in this repository.
The old files remain in Git history, but the database is now the source of
truth.

## Publishing

The site is deployed on Vercel with the `@astrojs/vercel` adapter and rendered
on demand. A new note, page or subject is live as soon as its row is written to
Neon; there is no static rebuild or deploy hook to wait for.

Set `DATABASE_URL` in the Vercel project's environment variables (Production
and, if you want previews to edit the same wiki, Preview) and deploy with:

```bash
vercel --prod
```

The Vercel project must use the repository's `bun.lock` package manager. The
only required runtime variable is `DATABASE_URL`. `vercel.json` places the
functions in `syd1`, next to the Neon database.

`sanitize-html` is pinned to `2.18.2` (the current security fix) with an
`overrides` entry for `htmlparser2@8.0.2`. Newer `htmlparser2` releases are
ESM-only, and importing one from `sanitize-html`'s CommonJS entry fails in the
Vercel Node runtime.

## API

The public API is served by Astro endpoints on Vercel and by a Vite middleware
in `astro dev`. Both call the same handler (`src/integrations/wiki-api.mjs`).

| Endpoint | Purpose |
| --- | --- |
| `POST /api/wiki/save` | create/update a note |
| `POST/PUT /api/wiki/subject` | create/update a subject |
| `POST/PUT /api/wiki/page` | create/update a page |
| `POST /api/wiki/section` | add a subheading to a page |
| `POST /api/wiki/move` | move a note between subheadings |
| `GET /api/wiki/data` | subjects, pages and notes |
| `GET /api/wiki/download?slug=…&format=md\|docx\|pdf` | one note as Markdown, DOCX or PDF |
| `GET /api/notes?slug=…` | one note plus rendered HTML |

The API accepts JSON from the same origin. It is intentionally unauthenticated;
see below before opening it to a large audience.

## Authentication, if you add it later

Reading is public and should stay that way. Authentication would only gate
writes. Some options, from lightest to strongest:

1. **Capability links.** Put a long random token in the edit URL
   (`/wiki/note?edit=<token>`); the API checks it. No accounts, but every link
   is a password, it is hard to revoke per person, and it leaks through referrers
   or screenshots.
2. **Turnstile + moderation.** Keep writes public, add Cloudflare Turnstile to
   the forms, rate-limit by IP, keep note revisions and an approval queue. Good
   for a community wiki, but vandalism is still possible until reviewed.
3. **Sign in with GitHub or Google.** Add an OAuth callback as another Astro
   endpoint, store users and roles (`viewer`, `editor`, `owner`) in Neon, and   issue a signed, `HttpOnly`, `SameSite=Lax` session cookie. Public pages stay
   public; only `/api/wiki/*` mutations check for an `editor` session. An
   allowlist of emails is the simplest version, and the existing GitHub repo
   already gives you an identity provider.
4. **Email magic links.** The same session model, with a one-time link sent by
   Resend/Postmark instead of OAuth. More code, no third-party identity.

The session cookie should be signed with a server secret, never put the
database URL in the browser, and validate ownership/authorization on the server
for every mutation. If the wiki remains public-write, at minimum add Turnstile,
rate limits and a revision history so edits can be reverted.

## Data model

Neon tables: `notes`, `subjects`, `pages` (subheadings live in the page's
`jsonb` sections column). Notes store Markdown in `body`; each request renders it
with a small safe-HTML allowlist (so `<kbd>`, callouts and toggles survive) while
scripts, event handlers and unsafe URLs are removed, because anyone can edit it.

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
```

`description`, `tags`, `section`, `updated`, `order` and `draft` are optional.
A `draft` note stays out of the site and the public list.

## Project structure

```
scripts/                         Neon status/API checks
vercel.json                      function region (syd1)
src/
  env.d.ts                       Astro request-local types
  integrations/load-local-env.mjs  Vite-free .env reader for local dev/build
  integrations/neon-store.mjs    schema and queries
  integrations/notes-api.mjs     shared read-only notes handler
  integrations/wiki-api.mjs      shared validation and write handlers
  integrations/wiki-editor.mjs   dev adapter for the same API
  integrations/markdown-render.mjs safe Markdown renderer
  components/                    sidebar, icon picker, note editor form
  layouts/BaseLayout.astro       app shell
  lib/site-data.ts               one Neon snapshot per request
  lib/                           Neon loaders, palette, frontmatter helpers
  pages/index.astro              subject grid
  pages/subjects/                subjects, pages, new/edit forms
  pages/wiki/[...slug].astro     a note and its in-place editor
  pages/api/notes.js             Vercel endpoint for read-only notes
  pages/api/wiki/[...route].js   Vercel endpoint for the write API
  scripts/note-editor.ts         inline editing and autosave
  styles/global.css              the theme
```
