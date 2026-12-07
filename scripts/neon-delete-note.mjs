import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { neon } from '@neondatabase/serverless';
import { getDatabaseUrl } from './load-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const slug = process.argv[2]?.trim();

if (!slug) {
  console.error('Usage: node scripts/neon-delete-note.mjs <slug>');
  process.exit(1);
}

const databaseUrl = await getDatabaseUrl(root);
if (!databaseUrl) {
  console.error('No DATABASE_URL in .env.local.');
  process.exit(1);
}

const sql = neon(databaseUrl);
const removed = await sql`
  DELETE FROM notes
  WHERE slug = ${slug}
  RETURNING slug
`;

console.log(`Removed ${removed.length} Neon cop${removed.length === 1 ? 'y' : 'ies'}.`);
