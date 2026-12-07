import { getCollection } from 'astro:content';
import { colorStyle, type SubjectColor } from './palette';
import { getWikiPages, type WikiPage } from './wiki';

export type Subject = {
  id: string;
  name: string;
  color: SubjectColor;
  order: number;
  count: number;
  pages: WikiPage[];
  style: string;
};

/** Every subject, with its notes, in display order. */
export async function getSubjects(): Promise<Subject[]> {
  const [entries, pages] = await Promise.all([getCollection('subjects'), getWikiPages()]);

  return entries
    .map((entry) => {
      const color = (entry.data.color ?? 'blue') as SubjectColor;
      const subjectPages = pages.filter((page) => page.subject === entry.id);

      return {
        id: entry.id,
        name: entry.data.name,
        color,
        order: entry.data.order,
        count: subjectPages.length,
        pages: subjectPages,
        style: colorStyle(color),
      };
    })
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}
