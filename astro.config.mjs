import { defineConfig } from 'astro/config';
import wikiEditor from './src/integrations/wiki-editor.mjs';

// The wikiEditor integration only runs in `astro dev`: it forwards the same
// /api/wiki/* requests that Cloudflare Pages Functions serve in production to
// the shared Neon-backed handler.
export default defineConfig({
  integrations: [wikiEditor()],
  markdown: {
    // VS Code Light+, the same palette the editor uses for live highlighting.
    shikiConfig: {
      theme: 'light-plus',
    },
  },
});
