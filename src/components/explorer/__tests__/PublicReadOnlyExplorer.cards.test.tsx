/** @jest-environment jsdom */
/**
 * frontend#561: the public explorer shows blocks as readable rows (height,
 * local time, tx count, short hash + copy, link) and never fabricates a
 * field the API did not send.
 */
import React from 'react';
import '@testing-library/jest-dom/jest-globals';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import PublicReadOnlyExplorer, {
  parseBlockDate,
  relativeTime,
  shortHash,
  toExplorerBlock,
} from '../PublicReadOnlyExplorer';

const HASH_A = '0x' + 'ab'.repeat(32);
const PREV_A = '0x' + 'cd'.repeat(32);

function backend(body: unknown, status = 200) {
  const calls: string[] = [];
  global.fetch = jest.fn(async (input: unknown) => {
    calls.push(String(input));
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return calls;
}

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

describe('helpers', () => {
  it('shortens a hash and keeps a short one intact', () => {
    expect(shortHash(HASH_A)).toBe('0xabababab…ababab');
    expect(shortHash('abc123')).toBe('abc123');
    expect(shortHash(null)).toBe('unavailable');
  });

  it('parses RFC3339 strings, epoch seconds and millis, and rejects junk', () => {
    expect(parseBlockDate('2026-10-19T00:58:00Z')?.toISOString()).toBe('2026-10-19T00:58:00.000Z');
    expect(parseBlockDate(1_760_000_000)?.getTime()).toBe(1_760_000_000_000);
    expect(parseBlockDate(1_760_000_000_000)?.getTime()).toBe(1_760_000_000_000);
    expect(parseBlockDate('not a date')).toBeNull();
    expect(parseBlockDate(null)).toBeNull();
  });

  it('describes age in minutes, hours and days', () => {
    const now = Date.parse('2026-10-19T01:00:00Z');
    expect(relativeTime(new Date(now - 10_000), now)).toBe('just now');
    expect(relativeTime(new Date(now - 4 * 60_000), now)).toBe('4 min ago');
    expect(relativeTime(new Date(now - 3 * 3_600_000), now)).toBe('3 h ago');
    expect(relativeTime(new Date(now - 5 * 86_400_000), now)).toBe('5 d ago');
    expect(relativeTime(null, now)).toBeNull();
  });

  it('normalises a backend row and leaves unknown fields null', () => {
    expect(toExplorerBlock({ height: 7, hash: HASH_A, previousHash: PREV_A, timestamp: '2026-10-19T00:58:00Z', transactions: 3 })).toEqual({
      height: 7, hash: HASH_A, previousHash: PREV_A, timestamp: '2026-10-19T00:58:00Z', transactions: 3,
    });
    expect(toExplorerBlock({ number: '12', blockHash: HASH_A, tx_count: '0' })).toEqual({
      height: 12, hash: HASH_A, previousHash: null, timestamp: null, transactions: 0,
    });
    expect(toExplorerBlock({})).toEqual({ height: null, hash: null, previousHash: null, timestamp: null, transactions: null });
  });
});

describe('PublicReadOnlyExplorer', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/explore');
  });

  it('reads the public blocks route once and renders one row per block', async () => {
    const calls = backend({
      blocks: [
        { height: 44812, hash: HASH_A, previousHash: PREV_A, timestamp: '2026-10-19T00:58:00Z', transactions: 3 },
        { height: 44811, hash: '0x' + 'ef'.repeat(32), previousHash: '0x' + '01'.repeat(32), timestamp: '2026-10-19T00:56:43Z', transactions: 0 },
      ],
    });
    render(<MemoryRouter><PublicReadOnlyExplorer /></MemoryRouter>);
    expect(screen.getByTestId('explorer-loading')).toBeInTheDocument();

    const rows = await screen.findAllByTestId('explorer-block-row');
    expect(rows).toHaveLength(2);
    expect(calls).toEqual(['/api/blockchain/blocks?limit=25']);

    expect(screen.getByRole('heading', { level: 1, name: 'Block Explorer' })).toBeInTheDocument();
    // The block's name is the link to its own page, which still works after the block leaves the recent list.
    expect(screen.getByRole('link', { name: 'Block 44,812' })).toHaveAttribute('href', '/explore/block/44812');
    expect(screen.getByText('3 txs')).toBeInTheDocument();
    expect(screen.getByText('0 txs')).toBeInTheDocument();
    expect(screen.getByText('0xabababab…ababab').closest('code')).toHaveAttribute('title', HASH_A);
    // Local time is rendered as a <time> carrying the ISO instant.
    expect(rows[0].querySelector('time')).toHaveAttribute('datetime', '2026-10-19T00:58:00.000Z');
    expect(rows[0]).toHaveAttribute('id', 'block-44812');
    expect(screen.getByTestId('explorer-latest')).toHaveTextContent(/^Latest block 44,812 · .*Rows use local time. The train uses UTC\.$/);
  });

  it('puts the search and the first block at the top: no totals or instructions between them', async () => {
    backend({ blocks: [{ height: 44812, hash: HASH_A, timestamp: '2026-10-19T00:58:00Z', transactions: 3 }, { height: 44811 }] });
    render(<MemoryRouter><PublicReadOnlyExplorer /></MemoryRouter>);
    await screen.findAllByTestId('explorer-block-row');
    // A sum over blocks whose count is unknown would be wrong, so there is none.
    expect(document.body.textContent).not.toMatch(/Transactions in|Latest height|from the public API/);
    expect(screen.queryByTestId('explore-search-message')).toBeNull();
  });

  it('"Copy link to this block" copies the block page URL, not a #block anchor (F5)', async () => {
    backend({ blocks: [{ height: 77, hash: HASH_A, timestamp: '2026-10-19T00:58:00Z', transactions: 1 }] });
    const writeText = jest.fn<(value: string) => Promise<void>>(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<MemoryRouter><PublicReadOnlyExplorer /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy link to this block' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/explore/block/77`));
  });

  it('copies the full hash to the clipboard and confirms', async () => {
    backend({ blocks: [{ height: 1, hash: HASH_A, timestamp: '2026-10-19T00:58:00Z', transactions: 1 }] });
    const writeText = jest.fn<(value: string) => Promise<void>>(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<MemoryRouter><PublicReadOnlyExplorer /></MemoryRouter>);
    const copy = await screen.findByRole('button', { name: 'Copy block hash' });
    fireEvent.click(copy);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(HASH_A));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(screen.getByText('1 tx')).toBeInTheDocument();
  });

  it('shows "unavailable" for fields the API did not send, never a placeholder', async () => {
    backend({ blocks: [{ height: 5 }] });
    render(<MemoryRouter><PublicReadOnlyExplorer /></MemoryRouter>);
    const card = await screen.findByTestId('explorer-block-row');
    expect(card.textContent).toContain('Block 5');
    expect(card.textContent).toContain('txs unavailable');
    expect(card.querySelector('time')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy block hash' })).not.toBeInTheDocument();
    expect(card.textContent).toMatch(/time unavailable.*hash unavailable/);
  });

  it('renders the error state when the edge does not answer, and retries on demand', async () => {
    const calls = backend({ error: 'down' }, 503);
    render(<MemoryRouter><PublicReadOnlyExplorer /></MemoryRouter>);
    expect(await screen.findByText('Live block data is unavailable')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(calls).toHaveLength(2));
  });

  it('renders the empty state for an empty list', async () => {
    backend({ blocks: [] });
    render(<MemoryRouter><PublicReadOnlyExplorer /></MemoryRouter>);
    expect(await screen.findByText('No blocks were returned')).toBeInTheDocument();
    expect(screen.queryAllByTestId('explorer-block-row')).toHaveLength(0);
  });
});

describe('Explore train integration', () => {
  const older = { height: 318, hash: PREV_A, timestamp: '2026-10-19T00:50:00Z', transactions: 0 };
  const latest = { height: 319, hash: HASH_A, previousHash: PREV_A, timestamp: '2026-10-19T00:51:17Z', transactions: 1 };
  const mount = (path = '/explore') => render(<MemoryRouter initialEntries={[path]}><PublicReadOnlyExplorer /></MemoryRouter>);

  it('keeps one list after search, with linked inspection, a real detail URL, and no producer request', async () => {
    const calls = backend({ blocks: [{ ...latest, producer: 'North' }, older] });
    mount();
    const train = await screen.findByRole('region', { name: 'Block train' });
    expect(screen.getByRole('search').compareDocumentPosition(train) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole('list')).toHaveLength(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    const inspect = screen.getByRole('button', { name: 'Inspect block 319' });
    fireEvent.click(inspect);
    expect(inspect).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Previous hash matches')).toBeVisible();
    expect(screen.getByText('North')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Block 319' })).toHaveAttribute('href','/explore/block/319');
    fireEvent.click(screen.getByRole('button', { name: 'Earlier block' }));
    expect(screen.getByRole('button', { name: 'Inspect block 318' })).toHaveAttribute('aria-pressed', 'true');
    expect(calls).toEqual(['/api/blockchain/blocks?limit=25']);
  });

  it.each([
    ['a missing height', { ...older, height: 317 }, /Gap in history/i],
    ['a long interval', { ...older, timestamp: '2026-10-19T00:47:00Z' }, /Late.*257 s/i],
    ['a different parent', { ...older, hash: 'aa'.repeat(32) }, /Parent hash mismatch/i],
  ] as const)('labels %s on the affected row without inventing a block', async (_case, before, expected) => {
    backend({ blocks: [latest, before] });
    mount();
    const rows = await screen.findAllByTestId('explorer-block-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(expected);
  });

  it('keeps the old rows explicitly stale on refresh failure and recovers on retry', async () => {
    backend({ blocks: [latest] });
    mount();
    await screen.findByRole('link', { name: 'Block 319' });
    backend({},503);
    fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
    await screen.findByText('Live block data is unavailable');
    expect(screen.getByText(/last snapshot/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Block 319' })).toBeVisible();
    backend({blocks:[latest,older]});
    fireEvent.click(screen.getByRole('button',{name:'Try again'}));
    await screen.findByRole('link',{name:'Block 318'});
    expect(screen.queryByText(/last snapshot/i)).toBeNull();
  });

  it('lands on the requested #block-N after asynchronous loading', async () => {
    backend({ blocks: [latest, older] });
    mount('/explore#block-318');
    await waitFor(()=>expect(screen.getByRole('link',{name:'Block 318'})).toHaveFocus());
  });
});
