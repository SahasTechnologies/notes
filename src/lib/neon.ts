import { loadEnv } from 'vite';
import { configure } from '../integrations/neon-store.mjs';

/**
 * The build and the dev server read the same database the deployed API uses.
 * Astro exposes server-side env vars on import.meta.env; `loadEnv` is the
 * fallback for a plain `astro build` where only .env.local exists.
 */
const fromProcess = () => {
  if (typeof process === 'undefined') return '';
  if (process.env?.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    return loadEnv('development', process.cwd(), '').DATABASE_URL ?? '';
  } catch {
    return '';
  }
};

const databaseUrl = String(import.meta.env.DATABASE_URL ?? '') || fromProcess();

if (databaseUrl) configure(databaseUrl);

export const hasDatabase = Boolean(databaseUrl);

export function requireDatabase() {
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL is required: notes, subjects and pages now live in Neon. Set it in .env.local or in the Pages build environment.',
    );
  }
}
