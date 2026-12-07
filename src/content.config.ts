import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { COLOR_KEYS } from './lib/palette';

/**
 * Every Markdown file in src/content/wiki is one note.
 * The file name is the URL slug: `study-notes.md` -> /wiki/study-notes
 *
 * A note can sit inside a page (a subtopic of a subject), which is what the
 * new-note flow creates. Older notes without a page stay visible on their
 * subject page under "Notes".
 */
const wiki = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/wiki' }),
  schema: z.object({
    title: z.string(),
    description: z.string().default(''),
    tags: z.array(z.string()).default([]),
    /** id of the subject this note belongs to, e.g. "mathematics" */
    subject: z.string().optional(),
    /** id of the page this note belongs to, e.g. "mathematics/algebra" */
    page: z.string().optional(),
    /** id of the subheading (section) inside that page */
    section: z.string().optional(),
    /** Lucide icon name, e.g. "FileText" */
    icon: z.string().default('FileText'),
    updated: z.coerce.date().optional(),
    order: z.number().default(100),
    draft: z.boolean().default(false),
  }),
});

/**
 * Subjects are the coloured folders on the home screen.
 * They live in one JSON file so the app can add new ones.
 */
const subjects = defineCollection({
  loader: file('./src/content/subjects.json'),
  schema: z.object({
    name: z.string(),
    color: z.enum(COLOR_KEYS as [string, ...string[]]).default('blue'),
    icon: z.string().default('BookOpen'),
    order: z.number().default(100),
  }),
});

export const collections = { wiki, subjects };
