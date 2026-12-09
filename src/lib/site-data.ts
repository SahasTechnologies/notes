import { getSubjects, type Subject } from './subjects';
import { getSubpages, type Subpage } from './subpages';
import { getWikiPages, type WikiPage } from './wiki';

export type SiteData = {
  subjects: Subject[];
  /** Every published note, including any whose subject row no longer exists. */
  pages: WikiPage[];
  subpages: Subpage[];
};

/**
 * Load the site once per request. `Astro.locals` is shared by the page and the
 * layout, so both render from the same snapshot instead of re-querying Neon.
 */
export async function getSiteData(locals: App.Locals): Promise<SiteData> {
  if (locals.siteData) return locals.siteData;

  const [pages, subpages] = await Promise.all([getWikiPages(), getSubpages()]);
  const subjects = await getSubjects({ notes: pages, subpages });
  const data = { subjects, pages, subpages };
  locals.siteData = data;
  return data;
}
