/** @jest-environment jsdom */
/**
 * Public search: /search?q=… (old links) and the box on /explore. A hash, an address or a block number opens its
 * own page; anything else is explained above the recent blocks.
 */
import React from 'react';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import PublicReadOnlySearch from '../PublicReadOnlySearch';
import PublicReadOnlyExplorer from '../../explorer/PublicReadOnlyExplorer';
import { retryStationQuality } from '../../../hooks/api/useWeatherQueries';
import { STATION_QUALITY_NOT_LIVE } from '../../../services/apiClient/weatherService';

const HASH = 'b'.repeat(64);
const ADDRESS = 'c'.repeat(40);
let requests: string[] = [];
let at: ReturnType<typeof useLocation>;
let go: ReturnType<typeof useNavigate>;

function Probe() { at = useLocation(); go = useNavigate(); return null; }
const url = () => decodeURIComponent(`${at.pathname}${at.search}`);

async function open(...entries: string[]) {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Probe />
        <Routes>
          <Route path="/" element={<p>home</p>} />
          <Route path="/search" element={<PublicReadOnlySearch />} />
          <Route path="/explore" element={<PublicReadOnlyExplorer />} />
          <Route path="/explore/*" element={<p>result page</p>} />
        </Routes>
      </MemoryRouter>,
    );
  });
}

const HITS: Array<[string, string, string]> = [
  ['a transaction hash', HASH.toUpperCase(), `/explore/tx/0x${HASH}`],
  ['an address', `wrf${ADDRESS.toUpperCase()}`, `/explore/address/0x${ADDRESS}`],
  ['a block number', '24356', '/explore/block/24356'],
  ['a block number as the site shows it', '1,024,356', '/explore/block/1024356'],
  ['a block number grouped with points', '24.356', '/explore/block/24356'],
];
const MISSES: Array<[string, string, RegExp]> = [
  ['a word', 'hello', /^That is not a block number, a transaction hash \(64 characters\) or an address/],
  ['a badly grouped number', '44,81', /^That is not a block number/],
  ['a block number longer than the edge admits', '12345678901', /^That block number is too large \(the most is 10 digits\)\. Recent blocks are listed below\.$/],
];

describe('public search', () => {
  beforeEach(() => {
    requests = [];
    global.fetch = jest.fn(async (input: Parameters<typeof fetch>[0]) => {
      requests.push(String(input));
      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
  });
  afterEach(() => cleanup());

  it.each(HITS)('/search?q= with %s opens its page, sends nothing itself, and Back leaves', async (_what, query, path) => {
    await open('/', `/search?q=${query}`);
    expect(url()).toBe(path);
    expect(requests).toEqual([]);
    await act(async () => go(-1));
    expect(url()).toBe('/');
  });

  it.each(MISSES)('/search?q= with %s lands on Explore with the query, the reason and the blocks', async (_what, query, reason) => {
    await open('/', `/search?q=${query}&from=mail`);
    expect(url()).toBe(`/explore?q=${query}&from=mail`);
    expect(screen.getByRole('heading', { level: 1, name: 'Block Explorer' })).toBeInTheDocument();
    expect(screen.getByTestId('explore-search-input')).toHaveValue(query);
    expect(screen.getByTestId('explore-search-message').textContent).toMatch(reason);
    expect(requests).toEqual(['/api/blockchain/blocks?limit=25']);
    await act(async () => go(-1));
    expect(url()).toBe('/');
  });

  it('/search without a query puts the visitor in the search box, with nothing to read first', async () => {
    await open('/search');
    expect(screen.getByRole('textbox', { name: 'Find a block, transaction or address' })).toHaveFocus();
    expect(screen.queryByTestId('explore-search-message')).toBeNull();
  });

  it('a block hash copied from the list opens that block; any other hash is looked up as a transaction', async () => {
    const blockHash = `0x${'d'.repeat(64)}`;
    global.fetch = jest.fn(async () => new Response(JSON.stringify({ blocks: [{ height: 44812, hash: blockHash }] }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;
    const search = (value: string) => {
      fireEvent.change(screen.getByRole('textbox', { name: 'Find a block, transaction or address' }), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    };
    await open('/explore');
    search(blockHash.toUpperCase().replace('0X', '0x'));
    expect(url()).toBe('/explore/block/44812');
    cleanup();
    await open('/explore');
    search(HASH);
    expect(url()).toBe(`/explore/tx/0x${HASH}`);
  });

  it.each(HITS)('the box on /explore opens the page of %s', async (_what, query, path) => {
    await open('/explore');
    expect(screen.queryByTestId('explore-search-message')).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Find a block, transaction or address' }), { target: { value: ` ${query} ` } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(url()).toBe(path);
  });

  it('the box on /explore explains a miss in place and does not read the blocks again', async () => {
    await open('/explore');
    fireEvent.change(screen.getByRole('textbox', { name: 'Find a block, transaction or address' }), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByTestId('explore-search-message')).toHaveTextContent('That is not a block number');
    expect(requests).toHaveLength(1);
    // The explanation goes as soon as the visitor edits.
    fireEvent.change(screen.getByRole('textbox', { name: 'Find a block, transaction or address' }), { target: { value: 'hell' } });
    expect(screen.queryByTestId('explore-search-message')).toBeNull();
  });

  it('a payout notification link (/explore?address=0x…) opens that address', async () => {
    await open(`/explore?address=0x${ADDRESS}`);
    expect(url()).toBe(`/explore/address/0x${ADDRESS}`);
    expect(requests).toEqual([]);
  });
});

describe('retryStationQuality', () => {
  it('never retries the backend\'s "no live quality score yet" answer', () => {
    expect(retryStationQuality(0, new Error(STATION_QUALITY_NOT_LIVE))).toBe(false);
  });

  it('retries transport failures up to three times', () => {
    const failure = new Error('network down');
    expect([0, 1, 2, 3].map(count => retryStationQuality(count, failure))).toEqual([true, true, true, false]);
  });
});
