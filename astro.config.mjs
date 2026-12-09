import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';
import wikiEditor from './src/integrations/wiki-editor.mjs';

// The wikiEditor integration only runs in `astro dev`: it forwards the same
// /api/wiki/* requests that the production server handles to the shared
// Neon-backed handler. Vercel renders the data-driven routes on demand so a
// new note, page or subject does not need a deployment before its URL exists.
export default defineConfig({
  adapter: vercel(),
  output: 'server',
  integrations: [wikiEditor()],
  markdown: {
    // VS Code Light+, the same palette the editor uses for live highlighting.
    shikiConfig: {
      theme: 'light-plus',
    },
  },
});
