import { getCollection } from 'astro:content';

export type WikiPage = {
  id: string;
  title: string;
  description: string;
  tags: string[];
  subject?: string;
  /** id of the page (subtopic) this note sits in, e.g. "mathematics/algebra" */
  page?: string;
  /** Lucide icon name */
  icon: string;
  updated?: Date;
  order: number;
};

/** Every published note, in sidebar order. */
export async function getWikiPages(): Promise<WikiPage[]> {
  const entries = await getCollection('wiki', ({ data }) => !data.draft);

  return entries
    .map((entry) => ({
      id: entry.id,
      title: entry.data.title,
      description: entry.data.description,
      tags: entry.data.tags,
      subject: entry.data.subject,
      page: entry.data.page,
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
