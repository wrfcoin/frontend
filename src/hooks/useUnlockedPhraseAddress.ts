import { useSyncExternalStore } from 'react';
import { walletProviderManager } from '../services/walletProviders/WalletProviderManager.js';

const EVENTS = ['walletConnected', 'walletDisconnected', 'accountsChanged'];

function subscribe(changed: () => void): () => void {
  EVENTS.forEach(event => walletProviderManager.on(event, changed));
  return () => EVENTS.forEach(event => walletProviderManager.off(event, changed));
}

function read(): string | null | undefined {
  const active = walletProviderManager.getActiveProvider() as { getType(): string } | null;
  if (!active || active.getType() !== 'custom') return null;
  const identity = walletProviderManager.getLoginIdentity() as { scheme?: string; address?: string } | null;
  return identity?.scheme === 'ed25519' && identity.address ? identity.address.toLowerCase() : undefined;
}

/**
 * The phrase wallet that is unlocked in this tab: its lowercase address, null when none is, undefined when that is
 * not certain. It asks the provider manager itself, so it is true on a page without a WalletProvider too, and it
 * follows at once when the wallet is locked or signed out.
 */
export const useUnlockedPhraseAddress = (): string | null | undefined => useSyncExternalStore(subscribe, read, read);
