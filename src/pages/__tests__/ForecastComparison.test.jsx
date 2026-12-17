/** @jest-environment jsdom */
import { readFileSync } from 'node:fs';
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Page from '../PublicCompetitionsPage';

const button = name => screen.getByRole('button', { name });
const select = file => fireEvent.change(screen.getByLabelText('Comparison JSON'), { target: { files: [file] } });
const load = data => {
  const text = JSON.stringify(data);
  select({ size: text.length, text: async () => text });
};
const original = globalThis.fetch;
beforeEach(async () => {
  globalThis.fetch = jest.fn(async () => ({ ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) }));
  render(<MemoryRouter><Page /></MemoryRouter>);
  await screen.findByText(/Forecast competitions are not available/);
  fireEvent.click(button('Compare forecasts'));
});
afterEach(() => {
  cleanup();
  globalThis.fetch = original;
});

test('comparison starts empty even with weekly data unavailable and never sends a file', () => {
  expect(button('Compare forecasts')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('status')).toHaveTextContent('No comparison loaded');
  expect(button('Open comparison')).toBeEnabled();
  expect(button('View synthetic example')).toBeEnabled();
  expect(screen.queryByRole('table')).toBeNull();
  fireEvent.click(button('Weekly activity'));
  expect(screen.getByRole('alert')).toHaveTextContent('Forecast competitions');
  expect(globalThis.fetch).toHaveBeenCalledTimes(2);
});

test('rejects oversized files before reading', async () => {
  const text = jest.fn();
  select({ size: 2 * 1024 * 1024 + 1, text });
  expect(await screen.findByRole('alert')).toHaveTextContent('2 MiB');
  expect(text).not.toHaveBeenCalled();
});

test.each(['invalid JSON', 'unrelated file', 'read error'])('handles %s without echoing input', async kind => {
  if (kind === 'unrelated file') load({ schema: 'wrfcomp-accuracy-v1', extra: 'sensitive-example' });
  else select({ size: 42, text: async () => {
    if (kind === 'read error') throw new Error('sensitive-example');
    return 'sensitive-example';
  } });
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not open');
  expect(document.body).not.toHaveTextContent('sensitive-example');
  expect(screen.queryByRole('table')).toBeNull();
  expect(globalThis.fetch).toHaveBeenCalledTimes(2);
});

const choose = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const sample = () => JSON.parse(readFileSync(new URL('../../data/forecastComparison/comparison-v1.json', import.meta.url), 'utf8'));
const slice = (data, name = 't2m') => data.slices.find(s => s.variable === name && s.lead_hours === 6);

test('demo is explicitly fictional, with like-for-like scores and independent airport views', async () => {
  fireEvent.click(button('View synthetic example'));
  await screen.findByText('Fictional example');
  expect(screen.getByLabelText('Variable')).toHaveFocus();
  expect(screen.getByLabelText('Lead time')).toHaveValue('6');
  expect(screen.getByLabelText('Airport')).toHaveValue('KDIJ');
  expect(screen.getByRole('img')).toHaveAccessibleName(/KDIJ.*Temperature.*K/);
  expect(document.body).toHaveTextContent(/4 of 6 matched/);
  expect(document.body).toHaveTextContent(sample().manifest_sha256);
  const summary = screen.getByRole('region', { name: 'All airports' });
  expect(summary).toHaveTextContent(/breeze-v2.*1.25 K.*\+0.25 K.*\+16.6667%/);
  expect(document.body).toHaveTextContent(/2024-02-01 14:00:00 UTC/);
  const allAirports = summary.textContent;
  choose('Airport', 'KEYW');
  fireEvent.click(button('Table'));
  const table = screen.getByRole('table');
  expect(table).toHaveAccessibleName(/KEYW.*Temperature.*K/);
  expect(table).toHaveTextContent(/Held/);
  expect(table).not.toHaveTextContent('Late');
  expect(summary.textContent).toBe(allAirports);
  choose('Lead time', '12');
  expect(summary).toHaveTextContent('-50%');
  expect(screen.getByRole('table')).toHaveTextContent('279');
  fireEvent.click(button('Close comparison'));
  expect(button('Open comparison')).toHaveFocus();
  expect(screen.queryByRole('table')).toBeNull();
  expect(globalThis.fetch).toHaveBeenCalledTimes(2);
});

test('distinguishes pressure, calm, true zero and absent values in local reports', async () => {
  load({ ...sample(), source: 'offline' });
  await screen.findByText('Offline report');
  choose('Variable', 'msl');
  expect(document.body).toHaveTextContent(/Mean sea.level pressure/);
  expect(document.body).toHaveTextContent(/80 Pa/);
  expect(document.body).toHaveTextContent(/Skill is unavailable.*baseline.*zero/i);
  choose('Variable', 'direction10');
  expect(document.body).toHaveTextContent(/clockwise.*359°.*1°/);
  fireEvent.click(button('Table'));
  const table = screen.getByRole('table');
  expect(table).toHaveTextContent(/359.000004°.*0.999996°/);
  choose('Airport', 'KEYW');
  expect(screen.getByRole('table')).toHaveTextContent(/Calm.*Unavailable/);
  choose('Variable', 'speed10');
  expect(screen.getByRole('table')).toHaveTextContent('0 m/s');
  choose('Variable', 'td2m');
  choose('Airport', 'KDIJ');
  expect(screen.getByRole('table')).toHaveTextContent(/Missing.*Late/);
  expect(globalThis.fetch).toHaveBeenCalledTimes(2);
});

test('an unmatched slice has neither numeric scores nor invented points', async () => {
  const report = sample();
  const s = slice(report);
  s.matched = 0;
  s.reference_mae = null;
  s.scores = s.scores.map(() => ({ mae: null, bias: null, skill: null, wins: 0, ties: 0, losses: 0 }));
  s.cases = s.cases.map(row => row.status !== 'matched' ? row : { ...row, status: 'missing', observed: null, reference: null, forecasts: [null, null] });
  load(report);
  expect(await screen.findByText(/No matched cases/)).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'All airports' })).not.toHaveTextContent('0 K');
  expect(screen.queryByRole('img')).toBeNull();
});

test('a rejected import clears old figures and the example label', async () => {
  load(sample());
  await screen.findByText('Fictional example');
  load({ ...sample(), extra: 'sensitive-example' });
  await screen.findByRole('alert');
  expect(screen.queryByRole('img')).toBeNull();
  expect(document.body).not.toHaveTextContent(/Fictional example|sensitive-example/);
});

test.each([
  ['unsupported version', d => { d.schema = 'v2'; }],
  ['incorrect source', d => { d.source = 'live'; }],
  ['extra field', d => { d.truth.path = 'sensitive-example'; }],
  ['duplicate method', d => { d.methods[0].id = d.methods[1].id; }],
  ['bad evidence digest', d => { d.reference.sha256 = 'a'; }],
  ['wrong method count', d => { d.methods.pop(); }],
  ['duplicate slice', d => { d.slices.push(slice(d)); }],
  ['incomplete lead', d => { d.slices.pop(); }],
  ['station pressure', d => { slice(d, 'msl').variable = 'sp'; }],
  ['wrong units', d => { slice(d, 'msl').unit = 'hPa'; }],
  ['unbounded lead', (_, s) => { s.lead_hours = 241; }],
  ['inconsistent total', (_, s) => { s.total++; }],
  ['inconsistent coverage', (_, s) => { s.matched--; }],
  ['deadline at issue', d => {
    for (const s of d.slices.filter(item => item.lead_hours === 6)) s.cases[0].cutoff_utc = '2024-02-01T12:00:00Z';
  }],
  ['hPa values labeled as Pa', d => { slice(d, 'msl').cases[0].reference = 1012; }],
  ['Celsius values labeled as kelvin', (_, s) => { s.cases[0].forecasts[0] = 15; }],
  ['dew point above temperature', d => { slice(d, 'td2m').cases[0].forecasts[1] = 290; }],
  ['conflicting hold', (_, s) => { s.cases.at(-1).status = 'late'; }],
  ['conflicting truth across leads', (_, s) => { s.cases[0].observed = 276; }],
  ['bad airport', (_, s) => { s.cases[0].airport = 'X'; }],
  ['repeated case', (_, s) => { s.cases[1] = s.cases[0]; }],
  ['mixed populations', (_, s) => { s.cases[0].airport = 'AAAA'; }],
  ['unordered cases', (_, s) => { s.cases.reverse(); }],
  ['grid cutoff mismatch', (_, s) => { s.cases[0].cutoff_utc = '2024-01-01T00:00:00Z'; }],
  ['late cutoff', (_, s) => { s.cases[0].cutoff_utc = s.cases[0].target_utc; }],
  ['unknown status', (_, s) => { s.cases[0].status = 'unknown'; }],
  ['calm temperature', (_, s) => { s.cases.at(-1).status = 'calm'; }],
  ['one-sided value', (_, s) => { s.cases[0].forecasts[1] = null; }],
  ['excluded zero', (_, s) => { s.cases.at(-1).observed = 0; }],
  ['extra value', (_, s) => { s.cases[0].forecasts.push(5); }],
  ['negative speed', d => { slice(d, 'speed10').cases[0].reference = -1; }],
  ['speed inconsistent with wind components', d => { slice(d, 'speed10').cases[0].observed = 30; }],
  ['opposite direction', d => { slice(d, 'direction10').cases[0].observed = 179; }],
  ['direction for a calm case', d => { const row = slice(d, 'direction10').cases[1]; row.observed = 0; }],
  ['direction outside circle', d => { slice(d, 'direction10').cases[0].reference = 360; }],
  ['skill against a perfect reference', d => { slice(d, 'msl').scores[0].skill = 0; }],
  ['bad counts', (_, s) => { s.scores[0].wins++; }],
  ['missing metric', (_, s) => { delete s.scores[0].bias; }],
  ['impossible bias', (_, s) => { s.scores[0].bias = 100; }],
  ['incorrect skill sign', (_, s) => { s.scores[1].skill = -0.5; }],
])('rejects %s', async (_, mutate) => {
  const data = sample();
  mutate(data, slice(data));
  load(data);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not open');
  expect(document.body).not.toHaveTextContent('sensitive-example');
  expect(screen.queryByRole('img')).toBeNull();
});

test('keyboard target inspection updates the deadline and marks a gap without drawing a value', async () => {
  load(sample());
  const slider = await screen.findByRole('slider', { name: 'Inspect target' });
  fireEvent.change(slider, { target: { value: '2' } });
  expect(slider).toHaveAttribute('aria-valuetext', '2024-02-03T18:00:00Z Late evidence');
  expect(screen.getByRole('img')).toHaveTextContent('Late');
  expect(document.body).toHaveTextContent('2024-02-03 14:00:00 UTC');
  expect(screen.getAllByText('Unavailable')).toHaveLength(4);
  expect(document.body).toHaveTextContent('1 tie · 1 loss');
});
