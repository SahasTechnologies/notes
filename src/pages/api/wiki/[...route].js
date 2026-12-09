import { handleWikiApi } from '../../../integrations/wiki-api.mjs';

export const prerender = false;

export async function ALL({ request }) {
  return handleWikiApi({
    request,
    env: { DATABASE_URL: String(globalThis.process?.env?.DATABASE_URL ?? '') },
    pathname: new URL(request.url).pathname,
  });
}
