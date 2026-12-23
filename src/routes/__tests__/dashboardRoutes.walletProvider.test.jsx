/** @jest-environment jsdom */
/** /dashboard shows cards that read the wallet; outside a wallet provider the whole page crashes. */
import React from 'react';
import dashboardRoutes from '../dashboardRoutes.jsx';
import FirstPartyWalletProvider from '../../components/wallet/FirstPartyWalletProvider';

const contains = (node, type) => Boolean(node && typeof node === 'object')
  && (node.type === type || React.Children.toArray(node.props?.children).some(child => contains(child, type)));

it('/dashboard renders inside the wallet provider', () => {
  const route = React.Children.toArray(dashboardRoutes().props.children).find(r => r.props.path === '/dashboard');
  expect(contains(route.props.element, FirstPartyWalletProvider)).toBe(true);
});
