import React, { Suspense, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import lazy from '../routes/lazyImport';
import FirstPartyWalletProvider from '../components/wallet/FirstPartyWalletProvider';
import { readSavedWallets } from '../components/wallet/WalletSwitcher';
import FEATURES from '../config/features';
import { holdsNoPhraseWallet } from '../services/walletVault';

const OwnWalletAddress = lazy(() => import('./OwnWalletAddress'));
const PasskeyWalletPage = lazy(() => import('./PasskeyWalletPage'));

/**
 * #passkey opens the passkey wallet. Plain /wallet opens the phrase wallet, unless a passkey wallet is certainly the
 * only one this browser holds. It never depends on who is signed in: that could change which wallet somebody sends
 * from without them choosing it.
 */
function opensPasskey(hash) {
  if (!FEATURES.passkeyWallet) return false;
  return hash === '#passkey' || (holdsNoPhraseWallet() && Boolean(readSavedWallets().passkey));
}

/**
 * Your wallet (/wallet): the phrase wallet and the passkey wallet (/wallet#passkey; /wallet/passkey leads there).
 * They stay two wallets with their own keys, balance and sends: one is mounted at a time, and only the phrase wallet
 * gets the wallet provider, as when each was a page of its own. The choice is made when the page is opened, so
 * creating or removing a wallet here does not swap the page under the visitor.
 */
export default function WalletPage() {
  const { hash, key } = useLocation();
  // `key` is a trigger, not an input: decided again on every navigation.
  const passkey = useMemo(() => opensPasskey(hash), [hash, key]);
  return (
    <Suspense fallback={<p role="status">Loading wallet…</p>}>
      {passkey ? <PasskeyWalletPage /> : <FirstPartyWalletProvider><OwnWalletAddress /></FirstPartyWalletProvider>}
    </Suspense>
  );
}
