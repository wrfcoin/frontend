/** @jest-environment jsdom */
/**
 * /forecasters holds how close forecasts came, who made them, and research. The old addresses lead to their heading,
 * which stays in place while the parts above it load, and the research result is never shown as a forecaster's score.
 */
import React from 'react';
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import Page from '../PublicForecastResultsPage';
import DeprecatedRedirect from '../../components/common/DeprecatedRedirect';

const FORECASTERS = {
  success: true, period: '7d', network: { forecasters: '1', forecasts: '4', rewardsMintedBaseUnits: '0' },
  rows: [{ rank: 1, profileKey: 'c_0123456789abcdef01234567', shortAddress: '0x0000…00a1', forecasts: '4', forecastsDelta: '1', skill: { reason: 'not yet' }, lastActiveAt: '2026-12-20T00:00:00Z' }],
  asOf: { height: '1', time: '2026-12-20T00:00:00Z' }, coverage: { skippedRecords: '0' },
};
let calls; let at; let go; let scrolled; let observers;
function Probe() { at = useLocation(); go = useNavigate(); return null; }
const url = () => `${at.pathname}${at.search}${at.hash}`;

beforeEach(() => {
  calls = []; scrolled = []; observers = [];
  globalThis.fetch = jest.fn(async input => {
    const path = String(input).replace(/^.*?\/api\//, '/api/');
    calls.push(path);
    const ok = path.startsWith('/api/forecasters');
    return { ok, status: ok ? 200 : 503, headers: { get: () => null }, json: async () => (ok ? FORECASTERS : {}) };
  });
  HTMLElement.prototype.scrollIntoView = function record() { scrolled.push(this.id); };
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; this.live = false; observers.push(this); }
    observe() { this.live = true; }
    disconnect() { this.live = false; }
  };
});
afterEach(() => { cleanup(); delete HTMLElement.prototype.scrollIntoView; delete globalThis.ResizeObserver; });
/** Something on the page changed its height. */
const grow = () => observers.filter(o => o.live).forEach(o => o.callback());

const open = async (...entries) => {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Probe />
        <Routes>
          <Route path="/" element={<p>home</p>} />
          <Route path="/forecasters" element={<Page />} />
          <Route path="/forecast-check" element={<DeprecatedRedirect to="/forecasters#accuracy" keepQuery />} />
          <Route path="/forecast-skill" element={<DeprecatedRedirect to="/forecasters#research" keepQuery />} />
        </Routes>
      </MemoryRouter>,
    );
  });
};

test('one page with three questions, each read once', async () => {
  await open('/forecasters');
  expect(screen.getByRole('heading', { level: 1, name: 'Forecast results' })).toBeInTheDocument();
  expect(screen.getAllByRole('heading', { level: 2 }).map(h => [h.id, h.textContent])).toEqual([
    ['accuracy', 'How close were the forecasts?'], ['forecasters', 'Who made them?'], ['research', 'Research'],
  ]);
  expect(calls.sort()).toEqual(['/api/forecast-verification/summary', '/api/forecasters?period=7d&limit=25']);
  expect(scrolled).toEqual([]);
});

test.each([['/forecast-check', 'accuracy'], ['/forecast-skill', 'research']])('%s leads to its heading, keeps its query, and Back leaves', async (from, id) => {
  await open('/', `${from}?from=mail`);
  expect(url()).toBe(`/forecasters?from=mail#${id}`);
  expect(document.getElementById(id)).toHaveFocus();
  expect(new Set(scrolled)).toEqual(new Set([id]));
  await act(async () => go(-1));
  expect(url()).toBe('/');
});

test('the heading is brought back when a part above it loads, until the visitor moves', async () => {
  await open('/forecast-skill');
  const before = scrolled.length;
  grow();
  expect(scrolled).toHaveLength(before + 1);
  fireEvent.wheel(window);
  grow();
  expect(scrolled).toHaveLength(before + 1);
});

test('one part that cannot be read leaves the others standing', async () => {
  await open('/forecasters');
  const accuracy = screen.getByRole('region', { name: 'How close were the forecasts?' });
  expect(within(accuracy).getByRole('alert')).toHaveTextContent('Forecast check is unavailable right now.');
  expect(within(screen.getByRole('region', { name: 'Who made them?' })).getAllByTestId('forecaster-row')).toHaveLength(1);
  // The evidence hand-in stays reachable.
  expect(within(accuracy).getByRole('form', { name: 'Hand in a forecast' })).toBeInTheDocument();
});

test('the research result is said to be nobody\'s score, and no forecaster row carries a skill figure', async () => {
  await open('/forecasters');
  const research = screen.getByRole('region', { name: 'Research' });
  expect(within(research).getByTestId('forecast-skill-separate')).toHaveTextContent('Its result is not the score of anyone listed above.');
  expect(research.textContent).not.toMatch(/0x[0-9a-f]{4}/i);
  const row = screen.getByTestId('forecaster-row');
  expect(row).toHaveTextContent('Not yet available');
  expect(row.textContent).not.toContain('%');
});
