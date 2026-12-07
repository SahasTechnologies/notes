import { getCollection } from 'astro:content';
import { colorStyle, type SubjectColor } from './palette';
import { getSubpages, type Subpage } from './subpages';
import { getWikiPages, type WikiPage } from './wiki';

export type Subject = {
  id: string;
  name: string;
  color: SubjectColor;
  /** Lucide icon name */
  icon: string;
  order: number;
  count: number;
  /** Notes directly under the subject (mostly notes written before pages existed). */
  notes: WikiPage[];
  /** Pages (subtopics) inside the subject. */
  subpages: Subpage[];
  style: string;
};

/** Every subject, with its pages and notes, in display order. */
export async function getSubjects(): Promise<Subject[]> {
  const [entries, notes, subpages] = await Promise.all([
    getCollection('subjects'),
    getWikiPages(),
    getSubpages(),
  ]);

  return entries
    .map((entry) => {
      const color = (entry.data.color ?? 'blue') as SubjectColor;
      const subjectNotes = notes.filter((note) => note.subject === entry.id);

      return {
        id: entry.id,
        name: entry.data.name,
        color,
        icon: entry.data.icon,
        order: entry.data.order,
        count: subjectNotes.length,
        notes: subjectNotes,
        subpages: subpages.filter((page) => page.subject === entry.id),
        style: colorStyle(color),
      };
    })
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}
