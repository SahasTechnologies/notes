import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { z } from 'astro/zod';

/**
 * Every Markdown file in src/content/wiki is one note.
 * The file name is the URL slug: `study-notes.md` -> /wiki/study-notes
 */
const wiki = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/wiki' }),
  schema: z.object({
    title: z.string(),
    description: z.string().default(''),
    tags: z.array(z.string()).default([]),
    /** id of the subject this note belongs to, e.g. "mathematics" */
    subject: z.string().optional(),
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
    color: z
      .enum(['pink', 'orange', 'red', 'purple', 'teal', 'blue', 'green', 'yellow'])
      .default('blue'),
    order: z.number().default(100),
  }),
});

export const collections = { wiki, subjects };
