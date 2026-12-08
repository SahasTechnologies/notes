/**
 * Wait for a Pages deploy to replace a static page with a new value.
 *
 * The deploy hook returns as soon as the build is queued, not when it has
 * finished, so edit forms poll the public route and only redirect once the
 * new name is actually in the HTML. Edit forms stay on the form if the build
 * does not finish in time.
 */
export async function waitForPublishedText(url: string, text: string, attempts = 90): Promise<boolean> {
  const encoded = String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (response.ok) {
        const html = await response.text();
        if (html.includes(text) || html.includes(encoded)) return true;
      }
    } catch {
      // A transient network error is treated like a build still in progress.
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  return false;
}
