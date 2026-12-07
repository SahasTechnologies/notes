import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Read the same key=value file `neon deploy` writes, without printing values.
 * `process.env` is intentionally left to the caller so a CI secret can win.
 */
export async function readLocalEnv(root) {
  let text = '';
  try {
    text = await fs.readFile(path.join(root, '.env.local'), 'utf8');
  } catch {
    return {};
  }

  const vars = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
    if (!match) continue;

    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    vars[match[1]] = value;
  }

  return vars;
}

export async function getDatabaseUrl(root) {
  const env = await readLocalEnv(root);
  return process.env.DATABASE_URL || env.DATABASE_URL || '';
}
