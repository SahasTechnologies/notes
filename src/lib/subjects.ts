import { listSubjects } from '../integrations/neon-store.mjs';
import { requireDatabase } from './neon';
import { colorStyle, type SubjectColor } from './palette';
import { type Subpage } from './subpages';
import { type WikiPage } from './wiki';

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

type SubjectData = {
  notes: WikiPage[];
  subpages: Subpage[];
};

/** Every subject, with its pages and notes, in display order. */
export async function getSubjects({ notes, subpages }: SubjectData): Promise<Subject[]> {
  requireDatabase();
  const subjects = await listSubjects();

  return subjects
    .map((subject) => {
      const color = (subject.color ?? 'blue') as SubjectColor;
      const subjectNotes = notes.filter((note) => note.subject === subject.id);

      return {
        id: subject.id,
        name: subject.name,
        color,
        icon: subject.icon,
        order: Number.isFinite(Number(subject.sort_order)) ? Number(subject.sort_order) : 100,
        count: subjectNotes.length,
        notes: subjectNotes,
        subpages: subpages.filter((page) => page.subject === subject.id),
        style: colorStyle(color),
      };
    })
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}
