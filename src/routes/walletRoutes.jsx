import React from 'react';
import { Route } from 'react-router-dom';
import lazy from './lazyImport';
import PageWrapper from '../components/common/PageWrapper';
import DeprecatedRedirect from '../components/common/DeprecatedRedirect';
import { PASSKEY_WALLET_PATH } from '../config/setupPaths';
import FEATURES from '../config/features';

const WalletPage = lazy(() => import('../pages/WalletPage'));
const GetStartedPage = lazy(() => import('../pages/GetStartedPage'));
const PasskeyBondPayoutPage = lazy(() => import('../pages/PasskeyBondPayoutPage'));

export default function walletRoutes() {
  return <>
    <Route path="/wallet" element={<PageWrapper tabType="wallet"><WalletPage /></PageWrapper>} />
    {FEATURES.passkeyWallet && <Route path="/wallet/passkey" element={<DeprecatedRedirect to={PASSKEY_WALLET_PATH} keepQuery />} />}
    {FEATURES.passkeyWallet && <Route path="/wallet/passkey/bond-payout" element={<PageWrapper tabType="wallet"><PasskeyBondPayoutPage /></PageWrapper>} />}
    <Route path="/onboarding" element={<PageWrapper tabType="wallet"><GetStartedPage /></PageWrapper>} />
  </>;
}
