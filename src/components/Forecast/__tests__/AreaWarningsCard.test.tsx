/** @jest-environment jsdom */
/** Official warnings card: honest about failed checks, never a false all-clear, sign-up and turn-off. Invented data. */
import React from 'react';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { jest, afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import edge from '../../../routes/__fixtures__/public-edge-allowlist.json';

const { default: AreaWarningsCard } = await import('../AreaWarningsCard');
const { rememberArea, rememberedAreas, browserHasAreaWarnings } = await import('../../../services/areaWarnings');

const SQUARE = '10.0,-140.1';
const base = {
  square: SQUARE, covered: true, checkedAt: '2026-07-01T12:00:00.000Z', officialUrl: 'https://forecast.weather.gov/MapClick.php?lat=10.0&lon=-140.1', warnings: [] as unknown[],
  notify: { webPushPublicKey: null, ntfyServer: 'https://ntfy.example.org' as string | null, checkEveryMinutes: 10 },
};
const WARNING = { event: 'Flash Flood Warning', hazard: 'rain', headline: 'Flash Flood Warning until 3 PM', office: 'NWS Example', severity: 'Severe', startsAt: null, endsAt: '2026-07-01T20:00:00.000Z' };
let calls: Array<{ path: string; method: string; body: any }>;
function serve(handler: (path: string, method: string) => { status?: number; body?: unknown }) {
  calls = [];
  globalThis.fetch = jest.fn(async (input: any, init: any) => {
    const path = new URL(String(input), 'https://test.invalid').pathname;
    calls.push({ path, method: init?.method, body: init?.body ? JSON.parse(init.body) : undefined });
    const { status = 200, body = {} } = handler(path, init?.method);
    return { ok: status < 400, status, json: async () => body } as any;
  }) as any;
}
const admitted = () => calls.every(c => (c.method === 'GET' ? edge.get : edge.post).some(r => new RegExp(r.path).test(c.path)));
beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('what is in force', () => {
  it('shows a warning with the official page', async () => {
    serve(() => ({ body: { ...base, warnings: [WARNING] } }));
    render(<AreaWarningsCard square={SQUARE} />);
    expect(await screen.findByText('Flash Flood Warning')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See the official page' }).getAttribute('href')).toBe(base.officialUrl);
    expect(screen.queryByText(/No official/)).toBeNull();
    expect(admitted()).toBe(true);
  });
  it('"no warning" comes with the time of the check and its limit', async () => {
    serve(() => ({ body: base }));
    render(<AreaWarningsCard square={SQUARE} />);
    expect((await screen.findByText(/No official rain, heat or wind warning was in force here when we checked/)).textContent).toMatch(/Checked .+ for the middle of this 11 km square/);
  });
  it.each([['none in force', []], ['one in force', [WARNING]]])('says which kinds are left out (%s)', async (_n, warnings) => {
    serve(() => ({ body: { ...base, warnings } }));
    render(<AreaWarningsCard square={SQUARE} />);
    expect(await screen.findByText(/Cold, snow and coastal warnings are not included/)).toBeTruthy();
  });
  it.each([['an error', { status: 502, body: {} }], ['an answer without a list', { body: { ...base, warnings: undefined } }], ['a link to another site', { body: { ...base, officialUrl: 'https://example.invalid/' } }]])(
    '%s is "could not be checked", never "no warning"', async (_n, reply) => {
      serve(() => reply);
      render(<AreaWarningsCard square={SQUARE} />);
      expect(await screen.findByText(/could not be checked just now/)).toBeTruthy();
      expect(screen.queryByText(/No official/)).toBeNull();
    });
  it.each<[string, Record<string, unknown>]>([
    ['a different square', { square: '11.0,-140.1' }],
    ['the wrong official page', { officialUrl: base.officialUrl.replace('10.0', '11.0') }],
    ['missing channel information', { notify: null }],
    ['a damaged warning', { warnings: [null] }],
    ['a numeric timestamp string', { checkedAt: '0' }],
    ['an impossible check date', { checkedAt: '2026-02-30T12:00:00Z' }],
    ['a numeric expiry string', { warnings: [{ ...WARNING, endsAt: '0' }] }],
    ['a warning outside coverage', { covered: false, warnings: [WARNING] }],
    ['an expired warning', { warnings: [{ ...WARNING, endsAt: '2026-07-01T11:59:59Z' }] }],
    ['a warning ending at the check', { warnings: [{ ...WARNING, endsAt: base.checkedAt }] }],
    ['an invalid timestamp', { checkedAt: 0 }],
    ['an invalid expiry time', { warnings: [{ ...WARNING, endsAt: 0 }] }],
    ['an invalid delivery server', { notify: { ...base.notify, ntfyServer: {} } }],
    ['an invalid polling interval', { notify: { ...base.notify, checkEveryMinutes: {} } }],
  ])('rejects %s before displaying a result', async (_label, over) => {
    serve(() => ({ body: { ...base, ...over } }));
    const { getAreaWarnings } = await import('../../../services/areaWarnings');
    expect((await getAreaWarnings(SQUARE)).ok).toBe(false);
  });
  it('shows the official result without sign-up controls when delivery is disabled', async () => {
    serve(() => ({ body: { ...base, warnings: [WARNING], notify: { ...base.notify, ntfyServer: null } } }));
    render(<AreaWarningsCard square={SQUARE} />);
    expect(await screen.findByText('Flash Flood Warning')).toBeTruthy();
    expect(screen.queryByText(/Tell me about new warnings/)).toBeNull();
    expect(calls.map(c => c.method)).toEqual(['GET']);
  });
  it('outside the U.S. it says so and offers no sign-up', async () => {
    serve(() => ({ body: { ...base, covered: false } }));
    render(<AreaWarningsCard square={SQUARE} />);
    expect(await screen.findByText(/does not cover this area/)).toBeTruthy();
    expect(screen.queryByText(/Tell me about new warnings/)).toBeNull();
  });
  it.each([[503, 'AREA_WARNINGS_DISABLED'], [404, null]])('nothing at all while it is off (%s)', async (status, code) => {
    serve(() => ({ status, body: { error: { code } } }));
    const { container } = render(<AreaWarningsCard square={SQUARE} />);
    await waitFor(() => expect(calls).toHaveLength(1));
    await Promise.resolve();
    expect(container.innerHTML).toBe('');
  });
});

describe('sign-up', () => {
  const add = async () => {
    render(<AreaWarningsCard square={SQUARE} />);
    fireEvent.click(await screen.findByLabelText('Heat'));
    fireEvent.change(screen.getByLabelText(/ntfy topic/), { target: { value: 'example-topic-000001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add topic' }));
  };
  it('sends the square, the chosen kinds and the topic, then can be turned off', async () => {
    serve((path) => (path.endsWith('/subscriptions') ? { status: 201, body: { hazards: ['rain', 'wind'], confirmed: true } } : path.endsWith('/unsubscribe') ? { body: { removed: 1 } } : { body: base }));
    await add();
    expect(await screen.findByText(/On. A first message should arrive/)).toBeTruthy();
    expect(calls[1]).toEqual({ path: '/api/area-warnings/subscriptions', method: 'POST', body: { square: SQUARE, hazards: ['rain', 'wind'], channel: 'ntfy', topic: 'example-topic-000001' } });
    fireEvent.click(screen.getByRole('button', { name: `Turn off ${SQUARE}` }));
    await waitFor(() => expect(rememberedAreas()).toEqual([]));
    expect(calls[2].body).toEqual({ square: SQUARE, channel: 'ntfy', topic: 'example-topic-000001' });
    expect(admitted()).toBe(true);
  });
  it('without its own ntfy server the card offers the browser only', async () => {
    Object.assign(globalThis, { PushManager: class {}, Notification: class {} });
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => undefined } });
    try {
      serve(() => ({ body: { ...base, notify: { ...base.notify, webPushPublicKey: `B${'x'.repeat(86)}`, ntfyServer: null } } }));
      const { container } = render(<AreaWarningsCard square={SQUARE} />);
      expect(await screen.findByRole('button', { name: 'Turn on in this browser' })).toBeTruthy();
      expect(container.textContent).not.toMatch(/ntfy|topic/i);
    } finally {
      delete (globalThis as any).PushManager; delete (globalThis as any).Notification; delete (navigator as any).serviceWorker;
    }
  });
  it('with one it names that server', async () => {
    serve(() => ({ body: base }));
    render(<AreaWarningsCard square={SQUARE} />);
    expect((await screen.findByText(/choose the server/)).textContent).toContain('https://ntfy.example.org');
  });
  it('a refused first message switches nothing on', async () => {
    serve((path) => (path.endsWith('/subscriptions') ? { status: 409, body: { error: { code: 'CHANNEL_REJECTED' } } } : { body: base }));
    await add();
    expect(await screen.findByText(/not accepted, so nothing was switched on/)).toBeTruthy();
    expect(rememberedAreas()).toEqual([]);
  });
  it('a first message that failed is not called a success', async () => {
    serve((path) => (path.endsWith('/subscriptions') ? { status: 201, body: { hazards: ['rain'], confirmed: false } } : { body: base }));
    await add();
    expect(await screen.findByText(/first message could not be sent/)).toBeTruthy();
  });
  it('a refusal changes nothing here', async () => {
    serve((path) => (path.endsWith('/subscriptions') ? { status: 409, body: { error: { code: 'TOO_MANY_AREAS' } } } : { body: base }));
    await add();
    expect(await screen.findByText(/already have three areas/)).toBeTruthy();
    expect(rememberedAreas()).toEqual([]);
  });
  it('knows when payout notifications must keep the shared browser subscription', () => {
    rememberArea({ square: SQUARE, hazards: ['rain'], channel: 'ntfy', topic: 'example-topic-000001' });
    expect(browserHasAreaWarnings()).toBe(false);
    rememberArea({ square: SQUARE, hazards: ['rain'], channel: 'webpush' });
    expect(browserHasAreaWarnings()).toBe(true);
  });
});

describe('clicking a notification', () => {
  const opened = async (url: unknown) => {
    const handlers: Record<string, (e: any) => void> = {};
    const openWindow = jest.fn();
    const self = { addEventListener: (n: string, h: any) => { handlers[n] = h; }, location: { origin: 'https://site.test' }, clients: { openWindow } };
    vm.runInNewContext(readFileSync('public/payout-push-sw.js', 'utf8'), { self, URL });
    handlers.notificationclick({ notification: { close: () => {}, data: { url } }, waitUntil: () => {} });
    return openWindow.mock.calls[0][0];
  };
  it.each([
    [base.officialUrl, base.officialUrl], ['https://site.test/explore?address=0x1', 'https://site.test/explore?address=0x1'],
    ['https://forecast.weather.gov.example.invalid/MapClick.php', 'https://site.test/explore'], ['https://example.invalid/MapClick.php', 'https://site.test/explore'],
    ['http://forecast.weather.gov/MapClick.php', 'https://site.test/explore'], ['javascript:alert(1)', 'https://site.test/explore'],
  ])('%s opens %s', async (url, want) => { expect(await opened(url)).toBe(want); });
});
