import { listNotes } from '../integrations/neon-store.mjs';
import { requireDatabase } from './neon';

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
  /** Server write version used to detect stale editors. */
  syncedAt?: string;
  order: number;
  body: string;
};

async function load(): Promise<WikiPage[]> {
  requireDatabase();

  const rows = await listNotes();
  return rows
    .map((row) => ({
      id: row.slug,
      title: row.title,
      description: row.description ?? '',
      tags: Array.isArray(row.tags) ? row.tags : [],
      subject: row.subject ?? undefined,
      page: row.page ?? undefined,
      section: row.section ?? undefined,
      icon: row.icon || 'FileText',
      updated: row.updated ? new Date(`${row.updated}T00:00:00Z`) : undefined,
      syncedAt: row.synced_at ? new Date(row.synced_at).toISOString() : undefined,
      order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 100,
      body: row.body ?? '',
    }))
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

/** Every published note in Neon, in sidebar order. */
export async function getWikiPages(): Promise<WikiPage[]> {
  // The site is rendered on demand on Vercel. A module-level cache would live
  // across requests in a warm function and serve an old sidebar after a write.
  return load();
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
