import { defineConfig } from 'astro/config';
import wikiEditor from './src/integrations/wiki-editor.mjs';

// The wikiEditor integration only runs in `astro dev`: it adds a small
// POST /api/wiki/save endpoint so the in-browser editor can write pages
// to src/content/wiki/. It is not part of the production build.
export default defineConfig({
  integrations: [wikiEditor()],
  markdown: {
    // VS Code Light+, the same palette the editor uses for live highlighting.
    shikiConfig: {
      theme: 'light-plus',
    },
  },
});
