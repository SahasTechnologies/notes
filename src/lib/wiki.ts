import { execFileSync } from 'node:child_process';
import { getCollection } from 'astro:content';

export type WikiPage = {
  id: string;
  title: string;
  description: string;
  tags: string[];
  subject?: string;
  /** id of the page (subtopic) this note sits in, e.g. "mathematics/algebra" */
  page?: string;
  /** id of the subheading (section) inside the page */
  section?: string;
  /** Lucide icon name */
  icon: string;
  updated?: Date;
  order: number;
};

/**
 * The production site is the committed set. `npm run build` also sees local,
 * untracked notes (including a private note), so a Git-based deploy must not
 * publish those by accident when someone builds and uploads `dist` manually.
 * In dev everything stays visible so new notes can be written before a commit.
 */
let trackedNoteIds: Set<string> | null | undefined;

function publishedNoteIds(): Set<string> | null {
  if (!import.meta.env.PROD) return null;
  if (trackedNoteIds !== undefined) return trackedNoteIds;

  try {
    const output = execFileSync(
      'git',
      ['-C', process.cwd(), 'ls-files', '-z', '--', 'src/content/wiki'],
      { encoding: 'utf8', maxBuffer: 4_000_000 },
    );
    trackedNoteIds = new Set(
      output
        .split('\0')
        .filter(Boolean)
        .map((file) => file.replace(/^src\/content\/wiki\//, '').replace(/\.md$/, '')),
    );
  } catch {
    // A build without Git (some CI checkouts) can only contain committed files.
    trackedNoteIds = null;
  }

  return trackedNoteIds;
}

export function isPublishedNote(id: string): boolean {
  const tracked = publishedNoteIds();
  return !tracked || tracked.has(id);
}

/** Every published note, in sidebar order. */
export async function getWikiPages(): Promise<WikiPage[]> {
  const entries = await getCollection('wiki', ({ data }) => !data.draft);

  return entries
    .filter((entry) => isPublishedNote(entry.id))
    .map((entry) => ({
      id: entry.id,
      title: entry.data.title,
      description: entry.data.description,
      tags: entry.data.tags,
      subject: entry.data.subject,
      page: entry.data.page,
      section: entry.data.section,
      icon: entry.data.icon,
      updated: entry.data.updated,
      order: entry.data.order,
    }))
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

export function formatDate(date?: Date): string {
  if (!date) return '';
  return new Intl.DateTimeFormat('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function readingTime(body: string): string {
  const words = body.trim().split(/\s+/).filter(Boolean).length;
  return `${Math.max(1, Math.round(words / 220))} min read`;
}
