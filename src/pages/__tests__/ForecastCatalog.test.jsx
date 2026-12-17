/** @jest-environment jsdom */
import { readFileSync } from 'node:fs';
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const fixture = name => readFileSync(new URL('../../data/forecastCatalog/' + name, import.meta.url), 'utf8');
const sample = () => JSON.parse(fixture('catalog-v1.json'));
let original;
// Jest resolves Vite's ?raw import as JSON. Give the consumer the original text instead.
await jest.unstable_mockModule('../../data/forecastCatalog/round-report.json', () => ({
  default: fixture('round-report.json'),
}));
const { default: Page } = await import('../PublicCompetitionsPage');
const button = name => screen.getByRole('button', { name });
const input = () => screen.getByLabelText('Catalog JSON');
const selectFile = data => fireEvent.change(input(), { target: { files: [{ text: async () => JSON.stringify(data) }] } });
const open = async () => {
  render(<MemoryRouter><Page /></MemoryRouter>);
  await screen.findByText(/Forecast competitions are not available/);
  fireEvent.click(button('Round catalog'));
};
beforeEach(() => {
  original = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL, fetch: globalThis.fetch };
  URL.createObjectURL = jest.fn(() => 'blob:test-local');
  URL.revokeObjectURL = jest.fn();
  globalThis.fetch = jest.fn(async () => ({ ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) }));
});
afterEach(() => {
  cleanup();
  URL.createObjectURL = original.createObjectURL;
  URL.revokeObjectURL = original.revokeObjectURL;
  globalThis.fetch = original.fetch;
});

test('opt-in synthetic catalog keeps weekly reads separate and offers only the pinned closed file', async () => {
  await open();
  expect(screen.getByText('No catalog loaded')).toBeInTheDocument();
  expect(screen.queryByText('demo-1')).toBeNull();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  fireEvent.click(button('View synthetic example'));
  await screen.findByText('Synthetic catalog');
  expect(document.body).toHaveTextContent(/2024-02-03 05:00:00 UTC/);
  expect(document.body).toHaveTextContent(/invitation.only/i);
  expect(document.body).toHaveTextContent(/no public submission/i);
  expect(document.body).toHaveTextContent(/no WRF/i);
  const closed = screen.getByRole('article', { name: 'demo-1' });
  expect(closed).toHaveTextContent(/Closed.*2 airports/);
  expect(closed).toHaveTextContent(sample().rounds[0].round_sha256);
  expect(closed).toHaveTextContent(sample().rounds[0].report.truth_sha256);
  expect(closed).toHaveTextContent(sample().rounds[0].report.seal_sha256);
  expect(closed).toHaveTextContent(sample().rounds[0].report.sha256);
  expect(screen.getByRole('article', { name: 'demo-2' })).toHaveTextContent(/Held.*Withheld/);
  expect(screen.getByRole('article', { name: 'demo-3' })).toHaveTextContent(/Accepting at snapshot.*2024-02-03 06:00:00 UTC.*Withheld/);
  const link = await within(closed).findByRole('link', { name: 'Download synthetic report' });
  expect(link).toHaveAttribute('href', 'blob:test-local');
  expect(link).toHaveAttribute('download', 'round-report.json');
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(URL.createObjectURL.mock.calls[0][0].size).toBe(sample().rounds[0].report.bytes);
  expect(screen.queryByRole('form')).toBeNull();
  fireEvent.click(button('Close catalog'));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-local');
  expect(screen.queryAllByRole('article')).toHaveLength(0);
  expect(globalThis.fetch).toHaveBeenCalledTimes(2);
});

test('local pilot can be empty or closed at the cutoff without offering the demo asset', async () => {
  await open();
  const catalog = sample();
  catalog.source = 'pilot';
  selectFile({ ...catalog, rounds: [] });
  await screen.findByText('Pilot catalog');
  expect(document.body).toHaveTextContent(/No rounds listed/);
  catalog.as_of_utc = catalog.rounds[2].deadline_utc;
  catalog.rounds[2].status = 'closed';
  selectFile(catalog);
  expect(await screen.findByRole('article', { name: 'demo-3' })).toHaveTextContent(/Closed.*Withheld/);
  expect(screen.getByRole('article', { name: 'demo-1' })).toHaveTextContent(/Available.*unavailable locally/i);
  expect(screen.queryByRole('link')).toBeNull();
  expect(globalThis.fetch).toHaveBeenCalledTimes(2);
});

test.each([
  ['length', r => { r.report.bytes++; }],
  ['unknown digest', r => { r.report.sha256 = 'a'.repeat(64); }],
  ['different rules', r => { r.round_sha256 = 'b'.repeat(64); }],
  ['different seal', r => { r.report.seal_sha256 = 'c'.repeat(64); }],
  ['different observations', r => { r.report.truth_sha256 = 'd'.repeat(64); }],
  ['different round', r => { r.round_id = 'another'; }],
])('does not offer a local report with %s mismatch', async (_, change) => {
  await open();
  const catalog = sample();
  change(catalog.rounds[0]);
  selectFile(catalog);
  await screen.findByText('Synthetic catalog');
  expect(document.body).toHaveTextContent(/unavailable locally/i);
  expect(screen.queryByRole('link')).toBeNull();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

test.each([
  ['schema', c => { c.schema = 'unknown'; }],
  ['source', c => { c.source = 'unrecognized'; }],
  ['extra field', c => { c.entries = ['never-render-this']; }],
  ['unexpected destination', c => { c.rounds[0].report.url = 'never-render-this'; }],
  ['missing field', c => { delete c.rounds[1].report; }],
  ['duplicate ID', c => { c.rounds[1].round_id = c.rounds[0].round_id; }],
  ['bad ID', c => { c.rounds[0].round_id = '../bad'; }],
  ['target order', c => { c.rounds.reverse(); }],
  ['ID order', c => { c.rounds.push({ ...c.rounds[2], round_id: 'a' }); }],
  ['airport range', c => { c.rounds[0].airport_count = 501; }],
  ['calendar date', c => { c.as_of_utc = '2024-02-31T05:00:00Z'; }],
  ['non-hour target', c => { c.rounds[0].target_utc = '2024-02-01T12:01:00Z'; }],
  ['deadline', c => { c.rounds[0].deadline_utc = c.rounds[0].target_utc; }],
  ['access', c => { c.rounds[0].access = 'public'; }],
  ['status', c => { c.rounds[1].status = 'unknown'; }],
  ['accepting at cutoff', c => { c.as_of_utc = c.rounds[2].deadline_utc; }],
  ['early closure', c => { c.rounds[2].status = 'closed'; }],
  ['held publication', c => { c.rounds[0].status = 'held'; }],
  ['withheld report', c => { c.rounds[0].publication = 'withheld'; }],
  ['missing released report', c => { c.rounds[0].report = null; }],
  ['digest', c => { c.rounds[0].report.truth_sha256 = 'A'.repeat(64); }],
  ['byte count', c => { c.rounds[0].report.bytes = 0; }],
])('rejects invalid %s and clears old results', async (_, change) => {
  await open();
  const catalog = sample();
  selectFile(catalog);
  await screen.findByText('Synthetic catalog');
  change(catalog);
  selectFile(catalog);
  expect(await screen.findByRole('alert')).toHaveTextContent(/Could not open/);
  expect(screen.queryAllByRole('article')).toHaveLength(0);
  expect(document.body).not.toHaveTextContent('never-render-this');
  expect(screen.queryByRole('link')).toBeNull();
});

test('replacing the demo with a pilot listing never reuses the synthetic download', async () => {
  await open();
  fireEvent.click(button('View synthetic example'));
  await screen.findByRole('link', { name: 'Download synthetic report' });
  selectFile({ ...sample(), source: 'pilot' });
  await screen.findByText('Pilot catalog');
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-local');
  expect(screen.queryByRole('link')).toBeNull();
  expect(document.body).toHaveTextContent(/unavailable locally/i);
  expect(globalThis.fetch).toHaveBeenCalledTimes(2);
});

test('the snapshot remains readable when local downloads are unsupported', async () => {
  await open();
  URL.createObjectURL = undefined;
  fireEvent.click(button('View synthetic example'));
  expect(await screen.findByRole('article', { name: 'demo-1' })).toHaveTextContent(/unavailable locally/i);
  expect(screen.queryByRole('link')).toBeNull();
});
