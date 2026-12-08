import { handleWikiApi } from '../../../src/integrations/wiki-api.mjs';

export async function onRequest({ request, env }) {
  return handleWikiApi({
    request,
    env,
    pathname: new URL(request.url).pathname,
  });
}
