# notes

A light, Notion-style study wiki built with [Astro](https://astro.build) and
[Neon](https://neon.tech). The home screen is a grid of coloured subjects; every
note, subject and page lives in Postgres, and the site is edited in the browser
without a login.

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # static site in dist/
```

`.env.local` must contain `DATABASE_URL` (run `neon deploy` to create it). The
same database is used by the local editor, the build and the deployed API.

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

`npm run build` renders the static site from Neon, so a Cloudflare Pages build
needs `DATABASE_URL` in its build environment.

Note edits are live: a note page asks `/api/notes?slug=…` for the current copy
and refreshes the article in place. New subjects, pages and notes are saved to
Neon immediately, but their URLs are new static routes, so they need a Pages
rebuild.

To make that automatic, create a deploy hook in Cloudflare Pages:

1. Cloudflare dashboard → **Workers & Pages** → **notes** → **Settings** →
   **Builds & deployments** → **Deploy hooks** → **Add deploy hook** for
   `main`.
2. Copy the hook URL and add it to the Pages project as
   `DEPLOY_HOOK_URL` (Settings → Environment variables → Production).
3. Add the same name locally to `.env.local` if you want dev writes to trigger
   a build too.

With the hook set, creating a subject, page or note triggers a build; the create
form polls for the new route and opens it when the build finishes. The subject
and page edit forms show a saved-but-pending message instead. Without a hook,
the data is safely in Neon and appears on the next deployment.

## API

The public API is served by Cloudflare Pages Functions in production and by a
Vite middleware in `astro dev`. Both call the same handler
(`src/integrations/wiki-api.mjs`).

| Endpoint | Purpose |
| --- | --- |
| `POST /api/wiki/save` | create/update a note |
| `POST/PUT /api/wiki/subject` | create/update a subject |
| `POST/PUT /api/wiki/page` | create/update a page |
| `POST /api/wiki/section` | add a subheading to a page |
| `POST /api/wiki/move` | move a note between subheadings |
| `GET /api/wiki/data` | subjects, pages and notes |
| `GET /api/notes?slug=…` | one note plus rendered HTML |
| `POST /api/wiki/publish` | trigger the deploy hook |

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
3. **Sign in with GitHub or Google.** Add an OAuth callback as another Pages
   Function, store users and roles (`viewer`, `editor`, `owner`) in Neon, and
   issue a signed, `HttpOnly`, `SameSite=Lax` session cookie. Public pages stay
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
`jsonb` sections column). Notes store Markdown in `body`; the build renders it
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
functions/api/notes.js           read-only notes API + one-note HTML
functions/api/wiki/[[route]].js  public write API (Pages Function)
scripts/                         Neon status/API checks
src/
  integrations/neon-store.mjs    schema and queries
  integrations/wiki-api.mjs      shared validation and write handlers
  integrations/wiki-editor.mjs   dev adapter for the same API
  integrations/markdown-render.mjs safe Markdown renderer
  components/                    sidebar, icon picker, note editor form
  layouts/BaseLayout.astro       app shell
  lib/                           Neon loaders, palette, frontmatter helpers
  pages/index.astro              subject grid
  pages/subjects/                subjects, pages, new/edit forms
  pages/wiki/[...slug].astro     a note and its in-place editor
  scripts/note-editor.ts         inline editing and autosave
  styles/global.css              the theme
```
