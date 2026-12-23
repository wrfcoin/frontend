import React from 'react';
import { WrfAlert } from '../DesignSystem/WrfAlert';

/** Shown where an NFT would be created, until the server has a route for it. */
const NftCreateUnavailable = () => (
  <WrfAlert severity="info" role="status" data-testid="nft-create-unavailable">Creating NFTs is not available yet.</WrfAlert>
);

export default NftCreateUnavailable;
