/** @jest-environment jsdom */
import { jest, expect, it, beforeEach, afterEach } from '@jest/globals';

Object.assign(globalThis, { __VITE_ENV__: { VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet', VITE_WRFCOIN_GENESIS_HASH: 'ee'.repeat(32) } });
const from = '0x' + '1'.repeat(40);
const to = '0x' + '2'.repeat(40);
// The earlier precision stress value exceeds the whole Mainnet cap. Keep it
// in the rejection case below and the unbounded Testnet arithmetic test.
const balance = '2007199254745992';
const chain = { chainId: '111', networkId:'mainnet', genesisHash:'ee'.repeat(32) };
const verified = (active=true) => ({ address:from,nonce:'7',chain,spendable_base_units:balance,
  transfer_fee:{active,scheduled:active,sponsorable:active,base_units:active?'5000':'0',
    feature:'transfer_fee_burn',next_height:101,burned:true} });
const quote = {
  from, to, amountBaseUnits: '150000000', nonce: '7', chainId: '111', networkId: 'mainnet' as const,
  feeBaseUnits: '5000', reviewedBalanceBaseUnits: balance, reviewedNextHeight:101,
};
let available: unknown;
const deviceSign = jest.fn<() => Promise<Uint8Array>>();
await jest.unstable_mockModule('../../../config/features', () => ({ FEATURES: { walletSend: true } }));
await jest.unstable_mockModule('../../walletVault', () => ({
  readVault: () => ({ address: from }), unlockVault: async () => ({ address: from, mnemonic: '' }),
}));
await jest.unstable_mockModule('../firstPartyKeys', () => ({
  deriveAccount: () => ({ address: from, publicKey: new Uint8Array(32), sign: () => new Uint8Array(64) }),
  deriveAccountForAddress: () => ({ address: from, publicKey: new Uint8Array(32), sign: () => new Uint8Array(64) }),
  bytesToHex: () => 'mock',
}));
await jest.unstable_mockModule('../deviceKeyStore', () => ({
  getOrCreateDeviceKey: jest.fn(), forgetDeviceKey: jest.fn(),
  loadDeviceKey: async () => ({ publicKeyHex: '12'.repeat(32), sign: deviceSign }),
}));
await jest.unstable_mockModule('../pqHybrid', () => ({
  deriveHybridAccountFromMnemonic: () => ({ classicalAddress: from, destroy: jest.fn() }),
  deriveHybridAccountForAddress: () => ({ classicalAddress: from, destroy: jest.fn() }),
  buildHybridSignedTransfer: () => ({ tagged_key_auth: {} }),
}));
const { submitVaultTransfer, previewVaultTransfer, BALANCE_CHANGED_MESSAGE } = await import('../vaultTransfer');
const { submitDeviceTransfer } = await import('../deviceSession');
const original = globalThis.fetch;
const request = jest.fn<typeof fetch>();
beforeEach(() => {
  localStorage.clear();
  available = balance;
  deviceSign.mockReset().mockResolvedValue(new Uint8Array(64));
  globalThis.fetch = request.mockReset().mockImplementation(async url => {
    const path = String(url);
    if (path.endsWith('/nonce')) return Response.json(verified());
    if (path.endsWith('/send')) return Response.json({ hash: 'mock-submission' });
    if (path === '/api/wallet/' + from) return Response.json({ address:from,chain,balance: available, earned_balance_total: '999999999999999999' });
    throw new Error('unexpected request');
  });
});
afterEach(() => { globalThis.fetch = original; });
const posts = () => request.mock.calls.filter(([, init]) => init?.method === 'POST');

it('reviews an exact spendable balance independently of lifetime earnings', async () => {
  const result = await previewVaultTransfer(from, to, '1.5');
  expect(result).toEqual(quote);
  expect(Object.isFrozen(result)).toBe(true);
});

it.each(['password', 'hybrid', 'device'])('a still-affordable one-unit change stops %s submission', async path => {
  available = '2007199254745993';
  const result = path === 'device'
    ? submitDeviceTransfer(quote, () => null)
    : submitVaultTransfer(quote, 'mock', undefined, path === 'hybrid' ? { hybridPqSuite: 0x10 } : undefined);
  await expect(result).rejects.toThrow(BALANCE_CHANGED_MESSAGE);
  expect(posts()).toHaveLength(0);
});

it('checks the exact balance again after co-signing even if the transfer still fits', async () => {
  const coSign = jest.fn(async () => { available = '2007199254745991'; return { assertion: 'mock' }; });
  await expect(submitVaultTransfer(quote, 'mock', coSign)).rejects.toThrow(BALANCE_CHANGED_MESSAGE);
  expect(coSign).toHaveBeenCalledTimes(1);
  expect(posts()).toHaveLength(0);
});

it('checks changes while the device confirmation is in flight', async () => {
  deviceSign.mockImplementation(async () => {
    available = '2007199254745991';
    return new Uint8Array(64);
  });
  await expect(submitDeviceTransfer(quote, () => null)).rejects.toThrow(BALANCE_CHANGED_MESSAGE);
  expect(deviceSign).toHaveBeenCalledTimes(1);
  expect(posts()).toHaveLength(0);
});

it('refuses a submission with no reviewed balance', async () => {
  const missing = { ...quote, reviewedBalanceBaseUnits: undefined };
  await expect(submitVaultTransfer(missing, 'mock')).rejects.toThrow(BALANCE_CHANGED_MESSAGE);
  expect(posts()).toHaveLength(0);
});

it('retains the exact balance on a valid inactive fee quote', async () => {
  request.mockResolvedValueOnce(Response.json(verified(false)));
  expect(await previewVaultTransfer(from, to, '1.5')).toEqual({ ...quote, feeBaseUnits: '0' });
});

it.each([null, '1.23', '-1'])('stops a review with an unreadable spendable balance (%s)', async invalid => {
  available = invalid;
  await expect(previewVaultTransfer(from, to, '1.5')).rejects.toThrow(BALANCE_CHANGED_MESSAGE);
  expect(posts()).toHaveLength(0);
});

it('an unchanged co-signed review posts only the transfer fields and assertion', async () => {
  const reviewed = await previewVaultTransfer(from, to, '1.5');
  expect(reviewed).toEqual(quote);
  await submitVaultTransfer(reviewed, 'mock', async () => ({ assertion: 'mock' }));
  expect(posts()).toHaveLength(1);
  expect(JSON.parse(String(posts()[0][1]?.body))).toEqual({
    from, to, amount: quote.amountBaseUnits, nonce: quote.nonce,
    auth_pubkey: 'mock', auth_signature: 'mock', security_key_auth: { assertion: 'mock' },
  });
});

it('stops an impossible Mainnet spendable quote even if repeated by both endpoints',async()=>{
  available='9007199254745992';
  request.mockResolvedValueOnce(Response.json({...verified(),spendable_base_units:available}));
  await expect(previewVaultTransfer(from,to,'1.5')).rejects.toThrow();
  expect(posts()).toHaveLength(0);
});

const send = (path: string) => (path === 'device'
  ? submitDeviceTransfer(quote, () => null)
  : submitVaultTransfer(quote, 'mock', undefined, path === 'hybrid' ? { hybridPqSuite: 0x10 } : undefined));
const answerSendWith = (reply: () => Response) => {
  const usual = request.getMockImplementation()!;
  request.mockImplementation(async (url, init) => (String(url).endsWith('/send') ? reply() : usual(url, init)));
};

it.each(['password', 'hybrid', 'device'].flatMap(path => [
  [path, 503, { error: { code: 'CORE4_UNAVAILABLE' } }], [path, 409, { error: { code: 'REPLAY_REJECTED' } }], [path, 202, { status: 'submitted' }],
] as const))('%s: a %s without a clear answer is reported as unclear and posted once', async (path, status, body) => {
  answerSendWith(() => Response.json(body, { status }));
  await expect(send(path)).rejects.toMatchObject({ name: 'SendUnclearError' });
  expect(posts()).toHaveLength(1);
});

it.each(['password', 'hybrid', 'device'])('%s: a refusal keeps its code', async path => {
  answerSendWith(() => Response.json({ error: { code: 'FEATURE_NOT_ACTIVE' } }, { status: 503 }));
  await expect(send(path)).rejects.toMatchObject({ status: 503, details: { code: 'FEATURE_NOT_ACTIVE' } });
});
