import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { jest } from '@jest/globals';
import BlockTrain from '../BlockTrain';
import { connection, normalizeBlocks } from '../trainModel';

const hash = (n) => n.toString(16).padStart(64, '0');
const block = (height, fields = {}) => ({
  height,
  hash: hash(height),
  previousHash: hash(height - 1),
  timestamp: 1700000000 + height * 77,
  transactions: 3,
  producer: 'West',
  ...fields,
});
const row = (h) => screen.getByRole('button', { name: new RegExp('Block ' + h + '\\b') });
const original = { matchMedia: window.matchMedia, IntersectionObserver: window.IntersectionObserver };
let inView;
beforeEach(() => {
  window.matchMedia = () => ({ matches: false });
  window.IntersectionObserver = class {
    constructor(cb) {
      inView = () => act(() => cb([{ isIntersecting: true }]));
    }
    observe() {}
    disconnect() {}
  };
});
afterEach(() => {
  Object.assign(window, original);
});

it('sorts supplied blocks without mutation and never supplies an omitted height', () => {
  const input = [block(23), block(21)];
  const { container } = render(<BlockTrain blocks={input} />);
  expect(input[0].height).toBe(23);
  expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(2);
  expect(row(23)).toHaveTextContent('Gap');
  expect(container.textContent).not.toContain('Block 22');
  expect(screen.getByRole('status')).toHaveTextContent(/gap/i);
});

it('uses full hashes, checks adjacency and distinguishes unknown from mismatched parents', () => {
  const prev = block(4, { hash: '0x' + 'a'.repeat(64) });
  expect(connection(prev, block(5, { previousHash: 'A'.repeat(64) }))).toBe('linked');
  expect(connection(prev, block(5, { previousHash: 'a'.repeat(31) + 'b' + 'a'.repeat(32) }))).toBe('mismatch');
  for (const previousHash of [null, 'aaaa', hash(0)])
    expect(connection(prev, block(5, { previousHash }))).toBe('unknown');
  expect(connection(prev, block(7, { previousHash: prev.hash }))).toBe('gap');
});

it('reports late intervals only for consecutive blocks and handles seconds, ms and ISO', () => {
  const { rerender } = render(
    <BlockTrain blocks={[block(5, { timestamp: 1700000000 }), block(6, { timestamp: 1700000200000 })]} />,
  );
  expect(row(6)).toHaveTextContent(/200 s/);
  rerender(
    <BlockTrain blocks={[block(5, { timestamp: 1700000000 }), block(8, { timestamp: '2023-11-14T22:16:40Z' })]} />,
  );
  expect(row(8)).toHaveTextContent('22:16:40 UTC');
  expect(row(8)).not.toHaveTextContent('200 s');
});

it('leaves unknown values unknown and zero transactions intact', () => {
  render(
    <BlockTrain
      blocks={[block(4, { transactions: null, producer: null, timestamp: null }), block(5, { transactions: 0 })]}
    />,
  );
  expect(row(4)).toHaveTextContent('Count unavailable');
  expect(row(4)).toHaveTextContent('Time unavailable');
  expect(row(4)).toHaveTextContent('Producer unavailable');
  expect(row(5)).toHaveTextContent('0 transactions');
});

it('keeps selection by full hash across arrivals and clears it on a same-height replacement', () => {
  const onSelect = jest.fn(),
    a = block(8),
    b = block(9);
  const { rerender } = render(<BlockTrain blocks={[a, b]} onSelect={onSelect} />);
  fireEvent.click(row(8));
  expect(onSelect).toHaveBeenCalledWith(a);
  rerender(<BlockTrain blocks={[block(11), block(10), b, a]} onSelect={onSelect} />);
  expect(row(8)).toHaveAttribute('aria-pressed', 'true');
  rerender(<BlockTrain blocks={[block(8, { hash: hash(999) }), b]} onSelect={onSelect} />);
  expect(row(8)).toHaveAttribute('aria-pressed', 'false');
  expect(row(9)).toHaveTextContent(/mismatch/i);
  expect(onSelect).toHaveBeenCalledTimes(1);
});

it('scrubs in chronological order with the keyboard and returns to latest', () => {
  const onSelect = jest.fn();
  render(<BlockTrain blocks={[block(13), block(11), block(12)]} onSelect={onSelect} />);
  fireEvent.change(screen.getByRole('slider'), { target: { value: '0' } });
  expect(row(11)).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Later block' }));
  expect(onSelect.mock.calls.map(([b]) => b.height)).toEqual([11, 12]);
  fireEvent.click(screen.getByRole('button', { name: /Latest/ }));
  expect(screen.getByRole('slider')).toHaveValue('2');
});

it('does not fetch block data and distinguishes pending, error, old and empty without placeholder wagons', () => {
  const load = jest.fn();
  const { rerender } = render(<BlockTrain loading blocks={[]} load={load} />);
  inView();
  expect(screen.getByRole('status')).toHaveTextContent(/Loading/);
  expect(load).not.toHaveBeenCalled();
  rerender(<BlockTrain error blocks={[]} load={load} />);
  expect(screen.getByRole('status')).toHaveTextContent(/unavailable/i);
  rerender(<BlockTrain blocks={[]} load={load} />);
  expect(screen.getByRole('status')).toHaveTextContent(/No blocks/);
  expect(screen.queryByRole('listitem')).toBeNull();
  rerender(<BlockTrain blocks={[block(5)]} error load={load} />);
  expect(screen.getByRole('status')).toHaveTextContent(/last snapshot/i);
  expect(row(5)).toBeVisible();
  expect(load).not.toHaveBeenCalled();
});

it('drops ambiguous or unusable identities instead of choosing a fork or fabricating a link', () => {
  const result = normalizeBlocks([
    null,
    block(7),
    block(7, { hash: hash(77) }),
    block(8),
    block(-2),
    block(9, { hash: null }),
  ]);
  expect(result.map((d) => d.height)).toEqual([8]);
});

it('uses current callbacks, syncs the folding door and pauses a stale model without reloading', async () => {
  const player = { pause: jest.fn(), play: jest.fn(), update: jest.fn(), resize: jest.fn(), dispose: jest.fn() };
  const mount = jest.fn(() => player),
    load = jest.fn(async () => mount),
    onSelect = jest.fn();
  const a = block(1),
    b = block(2);
  const { rerender } = render(<BlockTrain blocks={[a]} load={load} />);
  inView();
  await waitFor(() => expect(player.play).toHaveBeenCalled());
  rerender(<BlockTrain blocks={[a, b]} load={load} onSelect={onSelect} />);
  act(() => mount.mock.calls[0][1].onSelect(b.hash));
  expect(onSelect).toHaveBeenCalledWith(b);
  expect(player.update).toHaveBeenCalledWith(expect.objectContaining({ selectedHash: b.hash, open: true }));
  expect(row(2)).toHaveAttribute('aria-pressed', 'true');
  rerender(<BlockTrain blocks={[a, b]} stale load={load} onSelect={onSelect} />);
  expect(player.pause).toHaveBeenCalled();
  expect(load).toHaveBeenCalledTimes(1);
});

it('keeps the last valid window through refresh, then announces only linked extensions', async () => {
  const player = { pause: jest.fn(), play: jest.fn(), update: jest.fn(), resize: jest.fn(), dispose: jest.fn() };
  const load = jest.fn(async () => () => player);
  const before = [block(4), block(5)];
  const { rerender } = render(<BlockTrain blocks={before} load={load} />);
  inView();
  await waitFor(() => expect(player.play).toHaveBeenCalled());
  rerender(<BlockTrain loading blocks={before} load={load} />);
  expect(screen.getByRole('status')).toHaveTextContent(/refreshing/i);
  expect(player.pause).not.toHaveBeenCalled();
  rerender(<BlockTrain blocks={[...before, block(6)]} load={load} />);
  expect(screen.getByRole('status')).toHaveTextContent(/one new block/i);
  rerender(<BlockTrain blocks={[block(9), block(8), block(7), block(6)]} load={load} />);
  expect(screen.getByRole('status')).toHaveTextContent(/3 new blocks/);
  rerender(<BlockTrain blocks={[block(9), block(11)]} load={load} />);
  expect(screen.getByRole('status')).not.toHaveTextContent(/new block/i);
});

it('leaves keyboard inspection available on reduced motion without loading the model', () => {
  window.matchMedia = () => ({ matches: true });
  const load = jest.fn(),
    onSelect = jest.fn();
  const a = block(14, { hash: '0x' + 'f'.repeat(64), producer: 'North' });
  render(<BlockTrain blocks={[a]} load={load} onSelect={onSelect} />);
  inView();
  const button = row(14);
  button.focus();
  expect(button).toHaveFocus();
  fireEvent.click(button);
  expect(onSelect).toHaveBeenCalledWith(a);
  expect(screen.getByText(a.hash)).toBeVisible();
  expect(screen.getByRole('list')).toHaveTextContent('North');
  expect(load).not.toHaveBeenCalled();
});

it('does not silently reinterpret ambiguous time strings as UTC', () => {
  const [bad] = normalizeBlocks([block(8, { timestamp: '2026-12-20T09:00:00' })]);
  expect(bad.timestamp).toBeNull();
});
