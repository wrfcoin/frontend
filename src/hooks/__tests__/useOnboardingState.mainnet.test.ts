/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it } from '@jest/globals';

Reflect.set(globalThis, '__VITE_ENV__', { VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet' });
const { ONBOARDING_STEPS, onboardingStepIndex, useOnboardingState } = await import('../useOnboardingState');

beforeEach(() => localStorage.clear());

it('a mainnet build has no Fund step, and the wallet step leads straight to the next one', () => {
  expect(ONBOARDING_STEPS.map(s => s.key)).toEqual(['wallet', 'hardware', 'complete']);
  expect(onboardingStepIndex('fund')).toBe(-1);
  const { result } = renderHook(() => useOnboardingState());
  act(() => result.current.completeStep(0, { walletAddress: '0xabc' }));
  expect(result.current.steps[result.current.currentStep].key).toBe('hardware');
  act(() => result.current.skipStep(onboardingStepIndex('hardware')));
  act(() => result.current.completeStep(onboardingStepIndex('complete'), {}));
  expect(result.current.isComplete).toBe(true);
});

it('testnet progress saved at the same address is neither read as mainnet progress nor overwritten', () => {
  const saved = JSON.stringify({ currentStep: 3, completedSteps: { 0: {}, 1: { txHash: '0x1' } }, walletAddress: '0xtest' });
  localStorage.setItem('wrfcoin_onboarding', saved);
  const { result } = renderHook(() => useOnboardingState());
  expect(result.current.currentStep).toBe(0);
  expect(result.current.walletAddress).toBeNull();
  act(() => result.current.completeStep(0, { walletAddress: '0xmain' }));
  expect(localStorage.getItem('wrfcoin_onboarding')).toBe(saved);
});
