import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/**
 * Every Markdown file in src/content/wiki is one wiki page.
 * The file name is the page slug: `study-notes.md` -> /wiki/study-notes
 */
const wiki = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/wiki' }),
  schema: z.object({
    title: z.string(),
    description: z.string().default(''),
    tags: z.array(z.string()).default([]),
    updated: z.coerce.date().optional(),
    order: z.number().default(100),
    draft: z.boolean().default(false),
  }),
});

export const collections = { wiki };
