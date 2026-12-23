/** The app shell counts pages: without this line the switch would show the privacy sentence and count nothing. */
import { readFileSync } from 'node:fs';
import { expect, it } from '@jest/globals';

it('the app shell passes every path to the page counter, once', () => {
  const source = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8');
  expect(source.match(/^ {2}usePageCount\(location\.pathname\);$/gm)).toHaveLength(1);
});
