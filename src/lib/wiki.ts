import { getCollection } from 'astro:content';

export type WikiPage = {
  id: string;
  title: string;
  description: string;
  tags: string[];
  updated?: Date;
  order: number;
};

/** Every published wiki page, in sidebar order. */
export async function getWikiPages(): Promise<WikiPage[]> {
  const entries = await getCollection('wiki', ({ data }) => !data.draft);

  return entries
    .map((entry) => ({
      id: entry.id,
      title: entry.data.title,
      description: entry.data.description,
      tags: entry.data.tags,
      updated: entry.data.updated,
      order: entry.data.order,
    }))
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

export function allTags(pages: WikiPage[]): string[] {
  return [...new Set(pages.flatMap((page) => page.tags))].sort((a, b) => a.localeCompare(b));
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
