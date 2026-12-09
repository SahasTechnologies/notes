import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localEnvValue } from '../src/integrations/load-local-env.mjs';
import { handleNotesApi } from '../src/integrations/notes-api.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const databaseUrl = process.env.DATABASE_URL || localEnvValue('DATABASE_URL', root);
if (!databaseUrl) {
  console.error('No DATABASE_URL in .env.local.');
  process.exit(1);
}

const response = await handleNotesApi({
  request: new Request('https://notes.local/api/notes'),
  env: { DATABASE_URL: databaseUrl },
});
const result = await response.json();

console.log(
  JSON.stringify(
    {
      status: response.status,
      count: result.count,
      first: result.notes?.[0]
        ? {
            slug: result.notes[0].slug,
            title: result.notes[0].title,
            section: result.notes[0].section,
            updated: result.notes[0].updated,
          }
        : null,
      error: result.error,
    },
    null,
    2,
  ),
);

if (!response.ok) process.exitCode = 1;
