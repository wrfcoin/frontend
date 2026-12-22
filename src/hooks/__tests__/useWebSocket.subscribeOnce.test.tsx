/** @jest-environment jsdom */
import { jest } from '@jest/globals';
import { act, cleanup, render } from '@testing-library/react';
import { getWebSocketClient } from '../../services/websocketService';
import useWebSocket from '../useWebSocket';

/** Answers every subscribe the way the live server does. */
class AnsweringSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  static opened: AnsweringSocket[] = [];
  readyState = AnsweringSocket.CONNECTING;
  sent: Array<{ action: string; channel: string }> = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: (event: object) => void;

  constructor() {
    AnsweringSocket.opened.push(this);
    setTimeout(() => {
      this.readyState = AnsweringSocket.OPEN;
      this.onopen?.();
    }, 10);
  }

  send(raw: string) {
    const message = JSON.parse(raw);
    this.sent.push(message);
    setTimeout(() => this.push({ event: `${message.action}d`, payload: { channel: message.channel } }), 10);
  }

  push(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  close() {
    this.readyState = AnsweringSocket.CLOSED;
    this.onclose?.({});
  }
}

const originalSocket = global.WebSocket;
const client = getWebSocketClient();
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const socket = () => AnsweringSocket.opened[AnsweringSocket.opened.length - 1];
const sent = () => socket().sent.map(({ action, channel }) => `${action} ${channel}`);

// A new list and a new callback on every render, as the real pages do.
const Page = ({ channels = ['blocks', 'governance'], onMessage = (_event: string) => {} }) => {
  const { data } = useWebSocket({ channels: [...channels], onMessage: event => onMessage(event) });
  return <p>{data?.event ?? 'nothing yet'}</p>;
};

beforeEach(async () => {
  jest.useFakeTimers();
  global.WebSocket = AnsweringSocket as unknown as typeof WebSocket;
  client.connect();
  await pass(50);
  socket().sent = [];
});

afterEach(async () => {
  cleanup();
  client.disconnect();
  jest.clearAllTimers();
  jest.useRealTimers();
  global.WebSocket = originalSocket;
});

it('subscribes once however often the page renders', async () => {
  const page = render(<Page />);
  await pass(5_000);
  for (let i = 0; i < 50; i += 1) {
    page.rerender(<Page />);
    act(() => socket().push({ event: 'new_block', data: { height: i } }));
    await pass(100);
  }

  // The client already holds "blocks" itself.
  expect(sent()).toEqual(['subscribe governance']);
});

it('calls the newest callback', async () => {
  const first = jest.fn();
  const second = jest.fn();
  const page = render(<Page onMessage={first} />);
  page.rerender(<Page onMessage={second} />);
  act(() => socket().push({ event: 'new_block' }));

  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledWith('new_block');
});

it('leaves a channel when the last page using it closes', async () => {
  const one = render(<Page />);
  const two = render(<Page />);
  one.unmount();
  expect(sent()).toEqual(['subscribe governance']);

  two.unmount();
  expect(sent()).toEqual(['subscribe governance', 'unsubscribe governance']);
});

it('swaps channels when the list really changes', async () => {
  const page = render(<Page channels={['governance']} />);
  page.rerender(<Page channels={['weather:station-1']} />);

  expect(sent()).toEqual([
    'subscribe governance',
    'unsubscribe governance',
    'subscribe weather:station-1',
  ]);
});

it('asks once for each open channel after a reconnect', async () => {
  render(<Page />);
  render(<Page />);
  act(() => {
    client.disconnect();
    client.connect();
  });
  await pass(1_000);

  expect(sent()).toEqual(['subscribe blocks', 'subscribe governance']);
});
