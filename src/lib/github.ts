/**
 * The deployed site is a static build, so the in-browser editor is not part of
 * it. Editing actions on the live site open the same Markdown or JSON in
 * GitHub's web editor instead; a commit to main rebuilds the site on Pages.
 */
export const REPO = 'SahasTechnologies/notes';
export const BRANCH = 'main';

const REPO_URL = `https://github.com/${REPO}`;
const NOTE_DIR = 'src/content/wiki';

/** The GitHub editor for an existing note. */
export function editNoteUrl(slug: string): string {
  return `${REPO_URL}/edit/${BRANCH}/${NOTE_DIR}/${slug}.md`;
}

/** The GitHub editor for the subject list. */
export function editSubjectsUrl(): string {
  return `${REPO_URL}/edit/${BRANCH}/src/content/subjects.json`;
}

/**
 * A new-note editor with the frontmatter already filled in. The file name is
 * part of the path (not the `filename` query parameter, which can move the
 * file up a directory), and `value` pre-fills the contents.
 */
export function newNoteUrl(
  options: {
    subject?: string;
    page?: string;
    title?: string;
    icon?: string;
    slug?: string;
    updated?: string;
  } = {},
): string {
  const { subject, page, title = 'Untitled', icon = 'FileText', slug: requestedSlug, updated } = options;
  const lines = ['---', `title: ${JSON.stringify(title)}`];

  if (subject) lines.push(`subject: ${JSON.stringify(subject)}`);
  if (page) lines.push(`page: ${JSON.stringify(page)}`);
  lines.push(`icon: ${JSON.stringify(icon)}`);
  if (updated) lines.push(`updated: ${updated}`);
  lines.push('order: 100', '---', '', '## Start writing', '');

  const slug =
    requestedSlug ||
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') ||
    'untitled';
  const value = encodeURIComponent(lines.join('\n'));

  return `${REPO_URL}/new/${BRANCH}/${NOTE_DIR}/${slug}.md?value=${value}`;
}
