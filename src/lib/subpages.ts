import rawPages from '../content/pages.json';

export type Subpage = {
  /** "mathematics/algebra" — globally unique. */
  id: string;
  subject: string;
  /** "algebra" — the URL segment under the subject. */
  slug: string;
  name: string;
  icon: string;
  order: number;
};

type StoredPage = {
  id?: unknown;
  subject?: unknown;
  name?: unknown;
  icon?: unknown;
  order?: unknown;
};

const toSubpage = (entry: StoredPage): Subpage | null => {
  const id = typeof entry.id === 'string' ? entry.id.trim() : '';
  const subject = typeof entry.subject === 'string' ? entry.subject.trim() : '';
  const name = typeof entry.name === 'string' ? entry.name.trim() : '';
  if (!id || !subject || !name) return null;

  return {
    id,
    subject,
    slug: id.split('/').slice(1).join('/'),
    name,
    icon: typeof entry.icon === 'string' && entry.icon.trim() ? entry.icon.trim() : 'FileText',
    order: typeof entry.order === 'number' && Number.isFinite(entry.order) ? entry.order : 100,
  };
};

// A plain JSON import keeps an empty file as a valid "no pages yet" state,
// instead of an empty content collection, and Vite reloads it on write.
const stored = (rawPages as unknown as StoredPage[]) ?? [];
const pages: Subpage[] = stored
  .map(toSubpage)
  .filter((page): page is Subpage => page !== null)
  .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

/** Every page (subtopic), in display order. */
export async function getSubpages(): Promise<Subpage[]> {
  return pages;
}

export async function getSubpage(id: string | undefined): Promise<Subpage | undefined> {
  if (!id) return undefined;
  return pages.find((page) => page.id === id);
}

/** Pages belonging to one subject, in display order. */
export function subpagesFor(pages: Subpage[], subject: string): Subpage[] {
  return pages.filter((page) => page.subject === subject);
}
