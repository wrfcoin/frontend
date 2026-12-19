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
});
