/**
 * A release replaces the site's files, and their names change. A tab opened before it still asks for the old
 * names. This tells that apart from a real outage, where the same load fails because nothing answers.
 */

const PART_LOAD_ERRORS = [
  /failed to fetch dynamically imported module/i, // Chrome, Edge
  /error loading dynamically imported module/i, // Firefox
  /importing a module script failed/i, // Safari
  /unable to preload css/i, // Vite, for a page's styles
];
const CHECK_TIMEOUT_MS = 8000;

export const isPartLoadError = error =>
  PART_LOAD_ERRORS.some(pattern => pattern.test(String(error?.message ?? error ?? '')));

const entryScript = doc => doc.querySelector('script[type="module"][src]')?.getAttribute('src') ?? null;

/** The address of the missing file, if the browser names it and it is on this site. Safari names none. */
function missingFile(error, base) {
  const named = String(error?.message ?? '').match(/(?:https?:\/\/|\/)[^\s"')]+\.(?:js|css)\b/i)?.[0];
  if (!named) return null;
  const url = new URL(named, base);
  return url.origin === new URL(base).origin ? url.href : null;
}

/**
 * True only if the site answers, the file (when named) is gone, and the site now starts from another script
 * than this tab did. Anything unclear is false. It only reads; it never reloads.
 */
export async function siteWasUpdated(error, { fetchImpl = globalThis.fetch, doc = document, base = window.location.href } = {}) {
  if (!isPartLoadError(error)) return false;
  const controller = new globalThis.AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    const options = { cache: 'no-store', signal: controller.signal };
    const file = missingFile(error, base);
    if (file) {
      const { status } = await fetchImpl(file, { ...options, method: 'HEAD' });
      if (status !== 404 && status !== 410) return false;
    }
    const mine = entryScript(doc);
    const page = await fetchImpl(new URL('/', base).href, options);
    if (!mine || !page.ok) return false;
    const current = entryScript(new DOMParser().parseFromString(await page.text(), 'text/html'));
    return current !== null && current !== mine;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
