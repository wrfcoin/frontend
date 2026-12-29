import React, { useEffect, useState } from 'react';
import FirstPartyWalletProvider from './FirstPartyWalletProvider';
import {
  TAB_STORAGE_FULL_MESSAGE,
  TabPreserveError,
  clearActiveProvider,
  returnOldWalletRecord,
} from '../../services/secureWalletStorage';
import { clearWalletAuthSession } from '../../services/walletAuthService';
import { walletProviderManager } from '../../services/walletProviders/WalletProviderManager.js';
import { walletManager } from '../../utils/walletUtils';

/** Require an explicit vault unlock on every entry to public onboarding. */
export default function PublicWalletSetupProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [preserveError, setPreserveError] = useState(null);
  useEffect(() => {
    let cancelled = false;
    clearActiveProvider();
    clearWalletAuthSession();
    walletManager.lockWallet();
    // Preserve any old wallet record under its own unique key before clearing transient tab keys.
    // On failure (unreadable tab data or full storage), keep all tab data and its session secret,
    // and stop setup so no vault can be written or changed underneath the alert.
    try {
      returnOldWalletRecord();
      for (const key of ['wrfcoin_wallet_secure', 'wrfcoin_wallet_imported_secure', 'wrfcoin_wallet_session_secret']) {
        sessionStorage.removeItem(key);
      }
    } catch (err) {
      if (!cancelled) {
        setPreserveError(err instanceof TabPreserveError ? err.message : TAB_STORAGE_FULL_MESSAGE);
      }
    }
    walletProviderManager.disconnect().then(() => {
      if (!cancelled) setReady(true);
    }).catch(() => {
      if (!cancelled) setError(true);
    });
    return () => { cancelled = true; };
  }, []);
  if (error) return <p role="alert">Unable to lock the previous wallet session. Reload before unlocking.</p>;
  if (preserveError) {
    return (
      <section aria-label="Web wallet setup">
        <h2>Your WRFCoin wallet</h2>
        <p role="alert">{preserveError}</p>
      </section>
    );
  }
  return ready ? <FirstPartyWalletProvider>{children}</FirstPartyWalletProvider> : <p>Locking wallet…</p>;
}
