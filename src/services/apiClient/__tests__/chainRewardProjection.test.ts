import { beforeEach, afterEach, describe, expect, it, jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const fixture = JSON.parse(readFileSync(
  resolve('src/services/apiClient/__tests__/fixtures/chain-reward-example.json'), 'utf8',
));
const environment = globalThis as any;
const previous = environment.__VITE_ENV__;
const wallet = fixture.paid.ownerAddress;
const station = fixture.paid.stationId;
const jwt = (sub: string) => 'fixture.' + btoa(JSON.stringify({ sub })) + '.fixture';

let normalize: (raw: any, station: string) => any;
let setAuth: (token: string) => void;

beforeEach(async () => {
  jest.resetModules();
  environment.__VITE_ENV__ = {
    VITE_WRFCOIN_CHAIN_ID: '111',
    VITE_WRFCOIN_NETWORK_ID: 'mainnet',
    VITE_WRFCOIN_GENESIS_HASH: 'ab'.repeat(32),
  };
  normalize = (await import('../stationRegistrationService')).normalizeStationRewardProgress;
  setAuth = (await import('../../authTokenStore')).setAuthToken;
  setAuth(jwt(wallet));
});
afterEach(() => {
  environment.__VITE_ENV__ = previous;
});

describe('compiled node evidence projection', () => {
  it('shows the exact payment and leaves unknown event times absent', () => {
    const result = normalize(fixture.paid, station);
    expect(result.reward).toMatchObject({
      amountBaseUnits: '123400', blockHeight: 845,
      finalityPolicy: 'BFT', authoritativeFinalizedHeight: 846,
      canonicalHashCheckedAt: null, finalizedAt: null,
    });
    expect(result.contribution.approvals).toBeNull();
  });
  it('keeps a verified observation distinct from a payment and an unavailable result', () => {
    expect(normalize(fixture.pending, station).state).toBe('OBSERVATION_RECEIVED');
    expect(normalize(fixture.differentOwner, station).state).toBe('UNKNOWN');
  });
  it.each([
    ['chain','genesisHash','0x'+'ee'.repeat(32)], ['chain','chainId','888'],
    ['chain','networkId','testnet'], ['contribution','commitId','3'.repeat(64)],
    ['reward','amountBaseUnits','0'], ['reward','reason','forecast:invalid'],
    ['reward','provenanceClass','synthetic'], ['reward','blockHash','0'.repeat(64)],
    ['reward','authoritativeFinalizedHeight',844], ['reward','authoritativeFinalizedHeight',849],
    ['reward','accountEarnedAfter','123399'], ['reward','finalityPolicy','PROBABILISTIC_DEPTH'],
    ['reward','blockHeight',0], ['reward','address','0x'+'22'.repeat(20)],
    ['observation','acceptedAt','2026-01-01T00:00:00Z'],
  ])('holds on a mismatched %s %s', (field,key,value) => {
    const raw = JSON.parse(JSON.stringify(fixture.paid));
    raw[String(field)][String(key)] = value;
    expect(() => normalize(raw,station)).toThrow();
  });
  it('requires the active wallet, the correct station and the evidence version', () => {
    expect(() => normalize(fixture.paid,'different')).toThrow();
    for (const change of [{nodeEvidenceVersion:2},{nodeTip:844},{source:'unknown'},{evidenceFresh:false}]) {
      expect(() => normalize({...fixture.paid,...change},station)).toThrow();
    }
    setAuth(jwt('0x'+'33'.repeat(20)));
    expect(() => normalize(fixture.paid, station)).toThrow();
    setAuth('');
    expect(() => normalize(fixture.paid, station)).toThrow();
  });
  it('still refuses null genesis on pinned mainnet', () => {
    const raw = JSON.parse(JSON.stringify(fixture.paid));
    raw.chain.genesisHash = null;
    expect(() => normalize(raw, station)).toThrow();
  });
});

describe('unpinned testnet 888 display exception', () => {
  const loadWithEnv = async (env: Record<string, unknown>, token = jwt(wallet)) => {
    jest.resetModules();
    environment.__VITE_ENV__ = env;
    const mod = await import('../stationRegistrationService');
    const auth = await import('../../authTokenStore');
    auth.setAuthToken(token);
    return mod.normalizeStationRewardProgress;
  };
  const unpinnedEnv = { VITE_WRFCOIN_CHAIN_ID: '888', VITE_WRFCOIN_NETWORK_ID: 'testnet' };
  const clone = (base: any, overrides: Record<string, any> = {}) => ({
    ...JSON.parse(JSON.stringify(base)),
    chain: { chainId: '888', networkId: 'testnet', genesisHash: null },
    ...overrides,
  });
  const storedVerifying = () => ({
    schemaVersion: 1,
    stationId: station,
    ownerAddress: wallet,
    state: 'VERIFYING',
    asOf: '2027-01-15T08:02:00.000Z',
    evidenceFresh: true,
    registration: { state: 'REGISTERED', registeredAt: '2027-01-15T08:00:00.000Z' },
    chain: { chainId: '888', networkId: 'testnet', genesisHash: null },
    observation: {
      id: 'obs-1',
      digest: 'a'.repeat(64),
      observedAt: '2027-01-15T08:00:00.000Z',
      acceptedAt: '2027-01-15T08:00:01.000Z',
    },
    contribution: {
      commitId: 'commit-1',
      commitMinedHeight: 101,
      commitMinedHash: '0xcommit',
      approvals: 1,
      rejections: 0,
      requiredQuorum: 2,
      revealMinedHeight: null,
      revealMinedHash: null,
    },
    reward: null,
    diagnostic: null,
  });

  it('accepts OBSERVATION_RECEIVED and REWARDED node projections with genesisHash null when raw 888/testnet has no pin', async () => {
    const norm = await loadWithEnv(unpinnedEnv);
    const obs = norm(clone(fixture.pending), station);
    expect(obs.state).toBe('OBSERVATION_RECEIVED');
    expect(obs.chain).toEqual({ chainId: '888', networkId: 'testnet', genesisHash: null });

    const paid = norm(clone(fixture.paid), station);
    expect(paid.state).toBe('REWARDED');
    expect(paid.chain).toEqual({ chainId: '888', networkId: 'testnet', genesisHash: null });
    expect(paid.reward?.amountBaseUnits).toBe('123400');

    expect(norm(fixture.differentOwner, station).state).toBe('UNKNOWN');
  });

  it('accepts stored VERIFYING state with genesisHash null on unpinned 888/testnet and still checks owner', async () => {
    const norm = await loadWithEnv(unpinnedEnv);
    const verifying = norm(storedVerifying(), station);
    expect(verifying.state).toBe('VERIFYING');
    expect(verifying.chain).toEqual({ chainId: '888', networkId: 'testnet', genesisHash: null });

    const wrongOwner = await loadWithEnv(unpinnedEnv, jwt('0x' + '33'.repeat(20)));
    expect(() => wrongOwner(storedVerifying(), station)).toThrow();
    const unauth = await loadWithEnv(unpinnedEnv, '');
    expect(() => unauth(storedVerifying(), station)).toThrow();
  });

  it.each([
    ['wrong response chainId', { chainId: '777', networkId: 'testnet', genesisHash: null }],
    ['mainnet response chainId', { chainId: '111', networkId: 'testnet', genesisHash: null }],
    ['wrong response networkId', { chainId: '888', networkId: 'mainnet', genesisHash: null }],
    ['non-null genesis hash string', { chainId: '888', networkId: 'testnet', genesisHash: 'ab'.repeat(32) }],
    ['empty genesis hash string', { chainId: '888', networkId: 'testnet', genesisHash: '' }],
    ['missing genesisHash field', { chainId: '888', networkId: 'testnet' }],
  ])('refuses unpinned node projection with %s', async (_label, chain) => {
    const norm = await loadWithEnv(unpinnedEnv);
    expect(() => norm(clone(fixture.paid, { chain }), station)).toThrow();
  });

  it('refuses unpinned node projection for a wrong owner or missing token', async () => {
    const wrongOwner = await loadWithEnv(unpinnedEnv, jwt('0x' + '33'.repeat(20)));
    expect(() => wrongOwner(clone(fixture.paid), station)).toThrow();
    const noToken = await loadWithEnv(unpinnedEnv, '');
    expect(() => noToken(clone(fixture.paid), station)).toThrow();
  });

  it.each([
    ['missing raw VITE_WRFCOIN_NETWORK_ID', { VITE_WRFCOIN_CHAIN_ID: '888' }],
    ['raw chainId 777', { VITE_WRFCOIN_CHAIN_ID: '777', VITE_WRFCOIN_NETWORK_ID: 'testnet' }],
    ['raw chainId 0888', { VITE_WRFCOIN_CHAIN_ID: '0888', VITE_WRFCOIN_NETWORK_ID: 'testnet' }],
    ['missing raw VITE_WRFCOIN_CHAIN_ID', { VITE_WRFCOIN_NETWORK_ID: 'testnet' }],
    ['empty genesis pin', { ...unpinnedEnv, VITE_WRFCOIN_GENESIS_HASH: '' }],
    ['whitespace genesis pin', { ...unpinnedEnv, VITE_WRFCOIN_GENESIS_HASH: '   ' }],
    ['null genesis pin', { ...unpinnedEnv, VITE_WRFCOIN_GENESIS_HASH: null }],
    ['malformed genesis pin', { ...unpinnedEnv, VITE_WRFCOIN_GENESIS_HASH: 'not-a-hash' }],
    ['all-zero genesis pin', { ...unpinnedEnv, VITE_WRFCOIN_GENESIS_HASH: '0'.repeat(64) }],
    ['mainnet unpinned', { VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet' }],
  ])('refuses null genesis when build env has %s', async (_label, env) => {
    const norm = await loadWithEnv(env);
    expect(() => norm(clone(fixture.paid), station)).toThrow();
    expect(() => norm(storedVerifying(), station)).toThrow();
  });

  it('keeps the pinned 888/testnet path unchanged', async () => {
    const pin = 'cd'.repeat(32);
    const norm = await loadWithEnv({ ...unpinnedEnv, VITE_WRFCOIN_GENESIS_HASH: pin });
    expect(norm(clone(fixture.paid, { chain: { chainId: '888', networkId: 'testnet', genesisHash: `0x${pin}` } }), station).state).toBe('REWARDED');
    expect(() => norm(clone(fixture.paid), station)).toThrow();
    expect(() => norm(clone(fixture.paid, { chain: { chainId: '888', networkId: 'testnet', genesisHash: 'ee'.repeat(32) } }), station)).toThrow();
  });

  it('refuses a non-null genesisHash on a stored VERIFYING state when unpinned 888/testnet has no pin', async () => {
    const norm = await loadWithEnv(unpinnedEnv);
    const withHash = storedVerifying();
    (withHash.chain as any).genesisHash = 'ab'.repeat(32);
    expect(() => norm(withHash, station)).toThrow();
  });

  it('refuses stored chain states with wrong network, wrong owner, or pinned genesis mismatch', async () => {
    const unpinned = await loadWithEnv(unpinnedEnv);
    const wrongNet = storedVerifying();
    wrongNet.chain.networkId = 'mainnet';
    expect(() => unpinned(wrongNet, station)).toThrow();

    const pin = 'cd'.repeat(32);
    const pinned = await loadWithEnv({ ...unpinnedEnv, VITE_WRFCOIN_GENESIS_HASH: pin });
    const badPin = storedVerifying();
    (badPin.chain as any).genesisHash = 'ee'.repeat(32);
    expect(() => pinned(badPin, station)).toThrow();
    const okPin = storedVerifying();
    (okPin.chain as any).genesisHash = `0x${pin}`;
    expect(pinned(okPin, station).state).toBe('VERIFYING');
  });

  it.each(['AWAITING_OBSERVATION', 'OBSERVATION_RECEIVED', 'UNKNOWN'])('refuses ordinary %s when active wallet does not match owner or is missing', async state => {
    const base: Record<string, any> = {
      schemaVersion: 1,
      stationId: station,
      ownerAddress: wallet,
      state,
      asOf: '2027-01-15T08:02:00.000Z',
      evidenceFresh: state !== 'UNKNOWN',
      registration: { state: 'REGISTERED', registeredAt: '2027-01-15T08:00:00.000Z' },
      chain: null,
      observation: state === 'OBSERVATION_RECEIVED'
        ? { id: 'obs-1', digest: 'a'.repeat(64), observedAt: '2027-01-15T08:00:00.000Z', acceptedAt: '2027-01-15T08:00:01.000Z' }
        : null,
      contribution: null,
      reward: null,
      diagnostic: null,
    };
    const rightOwner = await loadWithEnv(unpinnedEnv, jwt(wallet));
    expect(rightOwner(base, station).state).toBe(state);
    const wrongOwner = await loadWithEnv(unpinnedEnv, jwt('0x' + '33'.repeat(20)));
    expect(() => wrongOwner(base, station)).toThrow();
    const noToken = await loadWithEnv(unpinnedEnv, '');
    expect(() => noToken(base, station)).toThrow();
  });

  it('compares validated hex addresses case-insensitively on reward evidence and owner match', async () => {
    const norm = await loadWithEnv(unpinnedEnv, jwt(wallet.toUpperCase().replace('0X', '0x')));
    const paid = clone(fixture.paid);
    paid.ownerAddress = '0x' + '11'.repeat(20);
    paid.reward.address = '0x' + 'Aa'.repeat(0) + '11'.repeat(20);
    // Use mixed-case letters to prove case-insensitive comparison.
    const mixed = '0x' + 'AbCdEf'.repeat(6) + '1234';
    const mixedNorm = await loadWithEnv(unpinnedEnv, jwt(mixed.toLowerCase()));
    const mixedPaid = clone(fixture.paid);
    mixedPaid.ownerAddress = mixed;
    mixedPaid.reward.address = mixed.toUpperCase().replace('0X', '0x');
    expect(mixedNorm(mixedPaid, station).state).toBe('REWARDED');
    // A different address is still refused.
    mixedPaid.reward.address = '0x' + '22'.repeat(20);
    expect(() => mixedNorm(mixedPaid, station)).toThrow();
    // Keep lint clean on norm/paid usage.
    expect(norm(paid, station).state).toBe('REWARDED');
  });
});
