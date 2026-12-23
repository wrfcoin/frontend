import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** Off by default: without the exact word "true" there is no page and no link to it. */
it.each([[undefined, false], ['', false], ['1', false], ['TRUE', false], ['true', true]])('VITE_ENABLE_API_TRY=%s -> %s', async (value, on) => {
  const { jest } = await import('@jest/globals');
  jest.resetModules();
  (globalThis as { __VITE_ENV__?: Record<string, string | undefined> }).__VITE_ENV__ = { VITE_ENABLE_API_TRY: value };
  const { FEATURES } = await import('../../config/features');
  expect(FEATURES.apiTry).toBe(on);
});

it('the route and the link on the downloads page both wait for the switch', () => {
  expect(read('routes/platformRoutes.jsx')).toContain('{FEATURES.apiTry && <Route path="/try-the-api"');
  expect(read('pages/PublicDownloadsPage.jsx')).toContain('{FEATURES.apiTry && <li><Link to="/try-the-api">');
});
