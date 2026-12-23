/**
 * @jest-environment jsdom
 */
import React from 'react';
import '@testing-library/jest-dom/jest-globals';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

(globalThis as any).__VITE_ENV__ = { VITE_WRFCOIN_CHAIN_ID: '888' };
const { deriveAccount } = await import('../../../services/walletCrypto/firstPartyKeys');
const WORDS = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const OWNER = deriveAccount(WORDS).address.toLowerCase();
const readVault = jest.fn<() => { address: string } | null>();
const unlockVault = jest.fn<(password: string) => Promise<{ mnemonic: string; address: string }>>();
const actualVault = await import('../../../services/walletVault');
await jest.unstable_mockModule('../../../services/walletVault', () => ({ ...actualVault, readVault, unlockVault }));
const { noticeSha256 } = await import('../../../services/walletCrypto/stationArchiveConsent');
const { default: StationArchiveConsentCard, NEEDS_NEW_ID, NO_WALLET } = await import('../StationArchiveConsentCard');
const { setAuthToken, clearAuthToken } = await import('../../../services/authTokenStore');

const ALIAS = 'st_84834b6d03b3'; // of the invented station pws-0123456789abcdef
const PARAGRAPHS = ['First paragraph.', 'Second paragraph.'];
const jwt = (sub: string) => `x.${Buffer.from(JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.x`;
const T = Date.UTC(2026, 11, 22, 12) / 1000;
const body = (over: Record<string, unknown> = {}, counter = 1, paragraphs = PARAGRAPHS) => ({
  success: true, needsNewId: false, answer: null, answeredAt: null, archiving: false, canSayYes: true, stoppedByHand: false,
  stationChanged: false, firstArchivedDay: null,
  notice: { kind: 'website', version: '2', sha256: noticeSha256(paragraphs), paragraphs },
  sign: { chainId: '888', networkId: 'testnet', stationId: 'pws-0123456789abcdef', ownerAddress: OWNER, counter, maxValiditySeconds: 600, serverTime: T },
  ...over,
});
const YES = { answer: 'yes', answeredAt: T, archiving: true, firstArchivedDay: '2026-12-23' };

let reads: { status: number; body: unknown }[];
let requests: { method: string; path: string; auth: string | null; body: any }[];
/** 'lost' = the connection breaks and no reply arrives, whatever the server did with the answer. */
let postAnswer: { status: number; body: unknown } | 'lost';

beforeEach(() => {
  requests = [];
  postAnswer = { status: 201, body: { success: true, answer: 'yes', firstArchivedDay: '2026-12-23' } };
  readVault.mockReturnValue({ address: OWNER });
  unlockVault.mockReset().mockImplementation(async (password) => {
    if (password !== 'right') throw new Error(`bad password ${password}`);
    return { mnemonic: WORDS, address: OWNER };
  });
  setAuthToken(jwt(OWNER));
  (globalThis as any).fetch = jest.fn(async (url: any, init: any = {}) => {
    const method = init.method ?? 'GET';
    requests.push({ method, path: String(url), auth: new Headers(init.headers).get('authorization'), body: init.body ? JSON.parse(init.body) : null });
    if (method === 'POST' && postAnswer === 'lost') throw new TypeError('Failed to fetch');
    const reply = method === 'POST' ? postAnswer as { status: number; body: unknown } : reads.length > 1 ? reads.shift()! : reads[0];
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => { cleanup(); clearAuthToken(); });

const show = (answers: unknown[], isOwner = true) => {
  reads = answers.map((a) => (a && typeof a === 'object' && 'status' in a ? a as { status: number; body: unknown } : { status: 200, body: a }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StationArchiveConsentCard stationId={ALIAS} isOwner={isOwner} />
    </QueryClientProvider>,
  );
};
const card = () => screen.findByTestId('station-archive-consent');
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const signWith = (password: string, name: string) => {
  fireEvent.change(screen.getByLabelText('Wallet password'), { target: { value: password } });
  press(name);
};
const posts = () => requests.filter((r) => r.method === 'POST');

describe('who sees the card', () => {
  it('nobody but the owner, and then without any request', async () => {
    show([body()], false);
    clearAuthToken();
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(requests).toEqual([]);
    expect(screen.queryByTestId('station-archive-consent')).toBeNull();
  });

  it.each([[404, 'NOT_FOUND'], [401, 'WALLET_LOGIN_REQUIRED'], [503, 'NOTICE_NOT_FINAL']])('nobody while it is off or the notice is a draft (%i %s)', async (status, code) => {
    show([{ status, body: { success: false, error: { code, message: 'x' } } }]);
    await waitFor(() => expect(requests).toHaveLength(1));
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(screen.queryByTestId('station-archive-consent')).toBeNull();
  });

  it('says so when the answer cannot be read, instead of showing nothing', async () => {
    show([{ status: 503, body: { success: false, error: { code: 'ARCHIVE_CONSENT_UNAVAILABLE', message: 'x' } } }]);
    expect(await card()).toHaveTextContent('cannot be shown right now');
    await new Promise((resolve) => { setTimeout(resolve, 1500); });
    expect(requests).toHaveLength(1); // asked once, never repeated on its own
    cleanup();
    show([body({}, 1, PARAGRAPHS), body()].map((b, i) => (i === 0 ? { ...b, notice: { ...b.notice, paragraphs: ['Swapped.'] } } : b)));
    expect(await card()).toHaveTextContent('cannot be shown right now');
  });

  it('an answer that belongs to another wallet is not shown', async () => {
    const other = body();
    other.sign.ownerAddress = `0x${'b'.repeat(40)}`;
    show([other]);
    expect(await card()).toHaveTextContent('cannot be shown right now');
    expect(screen.queryByTestId('archive-notice')).toBeNull();
  });

  it('an older station sees one sentence and no buttons', async () => {
    show([{ success: true, needsNewId: true, message: 'x' }]);
    expect(await card()).toHaveTextContent(NEEDS_NEW_ID);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('answering', () => {
  it('shows the whole notice and two buttons, and signs a yes after the password', async () => {
    show([body(), body(), body(YES, 2)]);
    expect(await card()).toHaveTextContent('Your answer: none yet. Nothing is archived.');
    for (const paragraph of PARAGRAPHS) expect(screen.getByText(paragraph)).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes, archive my readings', 'No, don\'t archive them']);
    press('Yes, archive my readings');
    expect(posts()).toEqual([]);
    expect(screen.getByText(PARAGRAPHS[0])).toBeInTheDocument(); // still readable while signing
    signWith('right', 'Sign my yes');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Your answer: yes, given .* Archiving starts with .*23.*2026.* \(UTC\)/));
    expect(posts()).toHaveLength(1);
    expect(posts()[0]).toMatchObject({ path: `/api/station-archive-consent/${ALIAS}`, auth: null, body: { answer: 'yes', counter: 1, noticeVersion: '2', expiresAt: T + 300 } });
    expect(requests[0].auth).toMatch(/^Bearer /);
    expect(JSON.stringify(posts()[0].body)).not.toContain('pws-');
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Stop archiving new days']);
  });

  it('takes the server time from just before signing, however long the owner read', async () => {
    const later = body();
    later.sign.serverTime = T + 3600;
    show([body(), later, body(YES, 2)]);
    await card();
    press('Yes, archive my readings');
    signWith('right', 'Sign my yes');
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].body.expiresAt).toBe(T + 3900);
  });

  it('signs nothing if the notice changed while the page was open', async () => {
    show([body(), body({}, 1, ['New text.'])]);
    await card();
    press('Yes, archive my readings');
    signWith('right', 'Sign my yes');
    expect(await screen.findByRole('alert')).toHaveTextContent('has changed');
    expect(unlockVault).not.toHaveBeenCalled();
    expect(posts()).toEqual([]);
  });

  it('asks once more before a stop, and "Keep archiving" sends nothing', async () => {
    show([body(YES, 2), body(YES, 2), body({ answer: 'no', answeredAt: T + 60 }, 3)]);
    await card();
    press('Stop archiving new days');
    expect(screen.getByTestId('archive-stop-warning')).toHaveTextContent('Days already in the archive stay there. Nobody can take them back.');
    // The signature covers the whole notice, so all of it stays on screen, below the warning.
    expect(within(screen.getByTestId('archive-notice')).getAllByText(/./).map((p) => p.textContent)).toEqual(PARAGRAPHS);
    expect(screen.getByText(PARAGRAPHS[1])).toBeVisible();
    expect(screen.getByTestId('archive-stop-warning').compareDocumentPosition(screen.getByTestId('archive-notice'))).toBe(4); // DOCUMENT_POSITION_FOLLOWING
    press('Keep archiving');
    expect(screen.getByRole('button', { name: 'Stop archiving new days' })).toBeInTheDocument();
    press('Stop archiving new days');
    postAnswer = { status: 201, body: { success: true, answer: 'no', firstArchivedDay: null } };
    signWith('right', 'Sign and stop');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Your answer: no, given .* No new days are archived\./));
    expect(posts()).toMatchObject([{ body: { answer: 'no', counter: 2 } }]);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes, archive my readings']);
  });

  it('a wrong password changes nothing and is never shown', async () => {
    show([body()]);
    await card();
    press('No, don\'t archive them');
    signWith('wrong-secret', 'Sign my no');
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to sign.');
    expect(document.body.innerHTML).not.toContain('wrong-secret');
    expect(posts()).toEqual([]);
  });

  it('shows the reason for a refusal', async () => {
    show([body()]);
    await card();
    postAnswer = { status: 409, body: { success: false, error: { code: 'STATION_NOT_ACTIVE', message: 'This station is not active right now.' } } };
    press('Yes, archive my readings');
    signWith('right', 'Sign my yes');
    expect(await screen.findByRole('alert')).toHaveTextContent('This station is not active right now.');
    expect(posts()).toHaveLength(1);
  });

  it('needs the owner\'s wallet in this browser', async () => {
    readVault.mockReturnValue({ address: `0x${'b'.repeat(40)}` });
    show([body()]);
    expect(await card()).toHaveTextContent(NO_WALLET);
    expect(NO_WALLET).toContain('recovery-phrase wallet');
    expect(NO_WALLET).toContain('A passkey wallet cannot answer.');
    expect(document.body).not.toHaveTextContent(/\b(12|24)[- ]word/); // both lengths are fine
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('an answer whose fate is not known', () => {
  const DOWN = { status: 503, body: { success: false, error: { code: 'ARCHIVE_CONSENT_UNAVAILABLE', message: 'internal detail' } } };
  const sayYes = async (answers: unknown[], reply: typeof postAnswer = 'lost') => {
    show(answers);
    await card();
    postAnswer = reply;
    press('Yes, archive my readings');
    signWith('right', 'Sign my yes');
    await waitFor(() => expect(posts()).toHaveLength(1));
  };
  const later = (seconds: number) => { const b = body(); b.sign.serverTime = T + seconds; return b; };
  const buttons = () => screen.queryAllByRole('button').map((b) => b.textContent);
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 100); });

  it('a yes that was stored while its reply was lost: unknown until a read succeeds, then the stop is offered', async () => {
    await sayYes([body(), body(), DOWN, DOWN, body(YES, 2)]);
    await waitFor(() => expect(buttons()).toEqual(['Check again']));
    expect(screen.getByRole('status')).toHaveTextContent('Your answer: unknown. We could not find out whether your "yes" arrived.');
    expect(document.body).not.toHaveTextContent('Nothing was changed');
    expect(document.body).not.toHaveTextContent('internal detail');
    press('Check again'); // still down
    await waitFor(() => expect(requests.filter((r) => r.method === 'GET')).toHaveLength(4));
    await waitFor(() => expect(buttons()).toEqual(['Check again']));
    press('Check again');
    await waitFor(() => expect(buttons()).toEqual(['Stop archiving new days']));
    expect(screen.getByRole('status')).toHaveTextContent(/Your answer: yes, given/);
    expect(document.body).not.toHaveTextContent('unknown');
    expect(posts()).toHaveLength(1); // nothing was signed or sent again
    expect(unlockVault).toHaveBeenCalledTimes(1);
  });

  it.each<[string, typeof postAnswer]>([
    ['no reply', 'lost'], ['a server failure', DOWN], ['a gateway failure', { status: 502, body: 'x' }],
    ['a reply that says something else', { status: 200, body: { success: true, answer: 'no' } }],
    ['another answer came first', { status: 409, body: { success: false, error: { code: 'ANSWER_OUT_OF_DATE', message: 'x' } } }],
  ])('%s: reads the state again by itself, once, and shows what is stored', async (_name, reply) => {
    await sayYes([body(), body(), body(YES, 2)], reply);
    await waitFor(() => expect(buttons()).toEqual(['Stop archiving new days']));
    await settle();
    expect(requests.map((r) => r.method)).toEqual(['GET', 'GET', 'POST', 'GET']);
  });

  it('a reply that names another answer is not taken as a confirmation', async () => {
    await sayYes([body(), body(), DOWN], { status: 200, body: { success: true, answer: 'no' } });
    await waitFor(() => expect(buttons()).toEqual(['Check again']));
    expect(screen.getByRole('status')).toHaveTextContent('Your answer: unknown.');
  });

  it('offers nothing to sign and shows no old status while it is checking', async () => {
    const answered = (globalThis as any).fetch;
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    (globalThis as any).fetch = jest.fn(async (url: any, init: any = {}) => {
      if ((init.method ?? 'GET') === 'GET' && posts().length > 0) await gate;
      return answered(url, init);
    });
    await sayYes([body(), body(), body(YES, 2)]);
    await waitFor(() => expect(buttons()).toEqual(['Checking…']));
    expect(screen.getByRole('status')).toHaveTextContent('Checking whether your "yes" arrived');
    expect(screen.getByRole('status')).not.toHaveTextContent('none yet');
    release();
    await waitFor(() => expect(buttons()).toEqual(['Stop archiving new days']));
  });

  it('stays on screen when the session ends or the feature goes off before it is known', async () => {
    await sayYes([body(), body(), { status: 401, body: { success: false, error: { code: 'WALLET_LOGIN_REQUIRED', message: 'x' } } }]);
    await waitFor(() => expect(buttons()).toEqual(['Check again']));
    expect(screen.getByRole('status')).toHaveTextContent('unknown');
  });

  it('says that it can still arrive while the signature is valid, and only then that it did not', async () => {
    await sayYes([body(), body(), later(5), later(359), later(361)]);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Your "yes" has not arrived so far. It can still arrive until'));
    expect(document.body).not.toHaveTextContent('Nothing was changed');
    press('Check again');
    await waitFor(() => expect(requests.filter((r) => r.method === 'GET')).toHaveLength(4));
    await settle();
    expect(screen.getByRole('status')).toHaveTextContent('can still arrive');
    press('Check again');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Your "yes" did not arrive and can no longer be stored. Nothing was changed.'));
    expect(buttons()).toEqual(['Yes, archive my readings', 'No, don\'t archive them']);
    expect(posts()).toHaveLength(1);
  });

  it('says so when a different answer is the one that was stored', async () => {
    show([body(YES, 2), body(YES, 2), body(YES, 3)]);
    await card();
    postAnswer = { status: 409, body: { success: false, error: { code: 'ANSWER_OUT_OF_DATE', message: 'x' } } };
    press('Stop archiving new days');
    signWith('right', 'Sign and stop');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Your "no" was not stored, because another answer arrived first.'));
    expect(screen.getByRole('status')).toHaveTextContent(/Your answer: yes, given/);
    expect(buttons()).toEqual(['Stop archiving new days']);
  });

  it('an answer the server confirmed stays confirmed when the page cannot be read again', async () => {
    await sayYes([body(), body(), DOWN], { status: 201, body: { success: true, answer: 'yes', firstArchivedDay: '2026-12-23' } });
    await waitFor(() => expect(buttons()).toEqual(['Check again']));
    expect(screen.getByRole('status')).toHaveTextContent('We have stored your "yes".');
    expect(document.body).not.toHaveTextContent('unknown');
  });

  it('a failure before signing says that nothing was sent, and sends nothing', async () => {
    show([body(), DOWN]);
    await card();
    press('Yes, archive my readings');
    signWith('right', 'Sign my yes');
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was signed or sent.');
    expect(posts()).toEqual([]);
    expect(unlockVault).not.toHaveBeenCalled();
  });

  it('a page that cannot be read makes no claim about what is stored', async () => {
    show([DOWN]);
    expect(await card()).toHaveTextContent('cannot be shown right now');
    expect(document.body).not.toHaveTextContent('Nothing was changed');
  });
});

describe('a station that cannot join', () => {
  const because = 'This station\'s public position on the chain is more exact than 0.1 degree, so it cannot join the archive.';
  it('gives the reason, offers only the no, and never a yes', async () => {
    show([body({ canSayYes: false, cannotJoinBecause: because })]);
    expect(await card()).toHaveTextContent(because);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['No, don\'t archive them']);
  });

  it('gives the reason once after a yes, with the stop', async () => {
    show([body({ ...YES, archiving: false, canSayYes: false, cannotJoinBecause: because }, 2)]);
    expect((await card()).textContent!.split(because)).toHaveLength(2);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Stop archiving new days']);
  });
});

describe('a yes that no longer counts', () => {
  it.each([
    ['stopped by hand', { stoppedByHand: true, firstArchivedDay: '2026-12-23' }, 'We have stopped archiving this station', true],
    ['ownership moved', { stationChanged: true, firstArchivedDay: '2026-12-23' }, 'so this yes has ended. Nothing new is being archived. Say yes again if you want to continue.', true],
    ['notice changed', {}, 'The notice has changed', true],
    ['station not active', { firstArchivedDay: '2026-12-23', canSayYes: false }, 'not active or cannot be checked', false],
    ['no final notice', { canSayYes: false }, 'The notice has changed', false],
  ])('%s: says nothing new is archived, and always offers the stop', async (_name, over, line, offersYes) => {
    show([body({ ...YES, archiving: false, firstArchivedDay: null, ...over }, 2)]);
    expect(await card()).toHaveTextContent(line);
    const names = screen.getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(offersYes ? ['Yes, archive my readings', 'Stop archiving new days'] : ['Stop archiving new days']);
  });
});
