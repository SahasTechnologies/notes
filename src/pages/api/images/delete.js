import { handleImageApi } from '../../../integrations/image-api.mjs';

export const prerender = false;

export async function POST({ request }) {
  return handleImageApi({
    request,
    env: {
      DATABASE_URL: String(globalThis.process?.env?.DATABASE_URL ?? ''),
      IMGPUSH_API_KEY: String(globalThis.process?.env?.IMGPUSH_API_KEY ?? ''),
    },
  });
}
