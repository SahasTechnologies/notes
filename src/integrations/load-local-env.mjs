import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const unquote = (value) => {
  const text = value.trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1);
  }
  return text;
};

/**
 * Read a value from the local env files without pulling Vite into the server
 * function. Vercel provides `process.env`, so this is only a development
 * fallback for `astro dev` and a plain local build.
 */
export function localEnvValue(name, root = process.cwd()) {
  let value = '';
  for (const file of ['.env', '.env.local']) {
    try {
      const text = readFileSync(resolve(root, file), 'utf8');
      for (const line of text.split(/\r?\n/)) {
        const match = line.match(new RegExp(`^\\s*${name}\\s*=\\s*(.*)\\s*$`));
        if (match) value = unquote(match[1]);
      }
    } catch {
      // A missing env file is normal in production.
    }
  }
  return value;
}
