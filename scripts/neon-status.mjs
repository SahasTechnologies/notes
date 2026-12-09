import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { neon } from '@neondatabase/serverless';
import { localEnvValue } from '../src/integrations/load-local-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const databaseUrl = process.env.DATABASE_URL || localEnvValue('DATABASE_URL', root);
if (!databaseUrl) {
  console.error('No DATABASE_URL in .env.local.');
  process.exit(1);
}

const sql = neon(databaseUrl);
const [{ count }] = await sql`SELECT count(*)::int AS count FROM notes`;
const newest = await sql`
  SELECT slug, title, section, to_char(updated, 'YYYY-MM-DD') AS updated, synced_at
  FROM notes
  ORDER BY synced_at DESC
  LIMIT 5
`;

console.log(JSON.stringify({ count, newest }, null, 2));
