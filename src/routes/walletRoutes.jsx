import React from 'react';
import { Route } from 'react-router-dom';
import lazy from './lazyImport';
import PageWrapper from '../components/common/PageWrapper';
import FirstPartyWalletProvider from '../components/wallet/FirstPartyWalletProvider';
import FEATURES from '../config/features';

const OwnWalletAddress = lazy(() => import('../pages/OwnWalletAddress'));
const GetStartedPage = lazy(() => import('../pages/GetStartedPage'));
const PasskeyWalletPage = lazy(() => import('../pages/PasskeyWalletPage'));
const PasskeyBondPayoutPage = lazy(() => import('../pages/PasskeyBondPayoutPage'));

export default function walletRoutes() {
  return <>
    <Route path="/wallet" element={<PageWrapper tabType="wallet"><FirstPartyWalletProvider><OwnWalletAddress /></FirstPartyWalletProvider></PageWrapper>} />
    {FEATURES.passkeyWallet && <Route path="/wallet/passkey" element={<PageWrapper tabType="wallet"><PasskeyWalletPage /></PageWrapper>} />}
    {FEATURES.passkeyWallet && <Route path="/wallet/passkey/bond-payout" element={<PageWrapper tabType="wallet"><PasskeyBondPayoutPage /></PageWrapper>} />}
    <Route path="/onboarding" element={<PageWrapper tabType="wallet"><GetStartedPage /></PageWrapper>} />
  </>;
}
