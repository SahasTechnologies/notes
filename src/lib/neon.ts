import { localEnvValue } from '../integrations/load-local-env.mjs';
import { configure } from '../integrations/neon-store.mjs';

/**
 * Read the database URL at runtime in the deployed server, while keeping the
 * existing local `.env.local` fallback for `astro dev` and plain builds.
 */
const fromRuntime = () => {
  try {
    return String(globalThis.process?.env?.DATABASE_URL ?? '');
  } catch {
    return '';
  }
};

const fromLocalEnv = () => {
  if (typeof process === 'undefined') return '';
  return localEnvValue('DATABASE_URL');
};

const databaseUrl =
  fromRuntime() || String(import.meta.env.DATABASE_URL ?? '') || fromLocalEnv();

if (databaseUrl) configure(databaseUrl);

export const hasDatabase = Boolean(databaseUrl);

export function requireDatabase() {
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL is required: notes, subjects and pages now live in Neon. Set it in .env.local or in the Vercel environment variables.',
    );
  }
}
