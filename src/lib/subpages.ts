import { listPages } from '../integrations/neon-store.mjs';
import { requireDatabase } from './neon';

export type SubpageSection = {
  id: string;
  name: string;
};

export type Subpage = {
  /** "mathematics/algebra" — globally unique. */
  id: string;
  subject: string;
  /** "algebra" — the URL segment under the subject. */
  slug: string;
  name: string;
  icon: string;
  /** Subheadings that group the notes inside this page. */
  sections: SubpageSection[];
  order: number;
};

let cache: Promise<Subpage[]> | null = null;

async function load(): Promise<Subpage[]> {
  requireDatabase();

  const rows = await listPages();
  return rows
    .map((row) => {
      const id = String(row.id ?? '').trim();
      const subject = String(row.subject ?? '').trim();
      const name = String(row.name ?? '').trim();
      if (!id || !subject || !name) return null;

      return {
        id,
        subject,
        slug: id.split('/').slice(1).join('/'),
        name,
        icon: String(row.icon ?? '').trim() || 'FileText',
        sections: Array.isArray(row.sections)
          ? row.sections
              .map((section) => {
                if (!section || typeof section !== 'object') return null;
                const sectionId = String((section as { id?: unknown }).id ?? '').trim();
                const sectionName = String((section as { name?: unknown }).name ?? '').trim();
                return sectionId && sectionName ? { id: sectionId, name: sectionName } : null;
              })
              .filter((section): section is SubpageSection => section !== null)
          : [],
        order: Number.isFinite(Number(row.order)) ? Number(row.order) : 100,
      };
    })
    .filter((page): page is Subpage => page !== null)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

/** Every page (subtopic), in display order. */
export async function getSubpages(): Promise<Subpage[]> {
  if (!cache || import.meta.env.DEV) cache = load();
  return cache;
}
