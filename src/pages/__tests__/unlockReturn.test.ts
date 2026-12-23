import { describe, it, expect } from '@jest/globals';
import { unlockReturnPath, UNLOCK_RETURN_STATE } from '../unlockReturn';

describe('unlockReturnPath', () => {
  it('accepts only the fixed return paths', () => {
    expect(unlockReturnPath(UNLOCK_RETURN_STATE.connectStation)).toBe('/onboarding#station');
    expect(unlockReturnPath(UNLOCK_RETURN_STATE.wallet)).toBe('/wallet');
    expect(unlockReturnPath(UNLOCK_RETURN_STATE.forecastNew)).toBe('/forecast/new');
    for (const ok of ['/challenges/ABCD-2345', '/duels/6f1d2c4e-8a8b-4c1e-9d6a-1f2e3d4c5b6a', '/competitions#duels', '/competitions#challenges']) {
      expect(unlockReturnPath({ returnTo: ok })).toBe(ok);
    }
    for (const bad of [{ returnTo: '/challenges/ABCD-2345/../../admin' }, { returnTo: '//evil.example/challenges/ABCD-2345' }, { returnTo: '/challenges/abcd-2345?next=x' }, { returnTo: '/challenges/ABCD-2345\n' }, { returnTo: '/duels/x' }, { returnTo: ['/wallet'] }, null, undefined, 'x', {}, { returnTo: 'https://evil.example/' }, { returnTo: '//evil.example' }, { returnTo: '/connect-station/../admin' }, { returnTo: '/forecast/new?next=//evil.example' }, { returnTo: '/forecast' }]) {
      expect(unlockReturnPath(bad)).toBeNull();
    }
  });
});
