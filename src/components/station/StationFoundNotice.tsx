import React from 'react';
import { WrfAlert } from '../DesignSystem/WrfAlert';

/** The answer to a registration was lost, but the station is on the owner's list. */
export default function StationFoundNotice({ name }: { name: string }) {
  return (
    <WrfAlert severity="success" role="status" title="Your station is registered" data-testid="station-found">
      The answer got lost, but <strong>{name}</strong> is on your station list, so you do not need to register it
      again. See <a href="/wallet">My stations in your wallet</a>.
    </WrfAlert>
  );
}
