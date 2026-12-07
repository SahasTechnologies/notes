import rawPages from '../content/pages.json';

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

type StoredPage = {
  id?: unknown;
  subject?: unknown;
  name?: unknown;
  icon?: unknown;
  sections?: unknown;
  order?: unknown;
};

const toSubpage = (entry: StoredPage): Subpage | null => {
  const id = typeof entry.id === 'string' ? entry.id.trim() : '';
  const subject = typeof entry.subject === 'string' ? entry.subject.trim() : '';
  const name = typeof entry.name === 'string' ? entry.name.trim() : '';
  if (!id || !subject || !name) return null;

  const sections: SubpageSection[] = Array.isArray(entry.sections)
    ? entry.sections
        .map((section) => {
          if (!section || typeof section !== 'object') return null;
          const id = typeof (section as { id?: unknown }).id === 'string' ? (section as { id: string }).id.trim() : '';
          const name =
            typeof (section as { name?: unknown }).name === 'string'
              ? (section as { name: string }).name.trim()
              : '';
          return id && name ? { id, name } : null;
        })
        .filter((section): section is SubpageSection => section !== null)
    : [];

  return {
    id,
    subject,
    slug: id.split('/').slice(1).join('/'),
    name,
    icon: typeof entry.icon === 'string' && entry.icon.trim() ? entry.icon.trim() : 'FileText',
    sections,
    order: typeof entry.order === 'number' && Number.isFinite(entry.order) ? entry.order : 100,
  };
};

// A plain JSON import keeps an empty file as a valid "no pages yet" state,
// instead of an empty content collection, and Vite reloads it on write.
const stored = Array.isArray(rawPages) ? (rawPages as unknown as StoredPage[]) : [];
const pages: Subpage[] = stored
  .map(toSubpage)
  .filter((page): page is Subpage => page !== null)
  .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

/** Every page (subtopic), in display order. */
export async function getSubpages(): Promise<Subpage[]> {
  return pages;
}

