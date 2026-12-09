import { handleNotesApi } from '../../integrations/notes-api.mjs';

export const prerender = false;

export async function ALL({ request }) {
  return handleNotesApi({
    request,
    env: { DATABASE_URL: String(globalThis.process?.env?.DATABASE_URL ?? '') },
  });
}
