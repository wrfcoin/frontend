import React from 'react';
import type { SxProps, Theme } from '@mui/material/styles';
import { WrfAlert } from '../DesignSystem/WrfAlert';
import { UNCLEAR_SEND_MESSAGE } from '../../services/walletCrypto/sendOutcome';
import type { PendingSendView } from '../../hooks/usePendingSend';

/** What this wallet's last send is doing. `lookAt` names what the page has to check, for example "your balance". */
export default function PendingSendNotice({ view, lookAt, note, onDismiss, sx }: {
  view: PendingSendView; lookAt: string; note?: string; onDismiss: () => void; sx?: SxProps<Theme>;
}) {
  switch (view) {
  case 'posted':
    return (
      <WrfAlert severity="warning" role="alert" title="No clear answer yet" data-testid="pending-send" sx={sx}>
        {UNCLEAR_SEND_MESSAGE} {note} This page checks by itself. If the chain shows no change, sending opens again about 11 minutes after that transfer.
      </WrfAlert>
    );
  case 'accepted':
    return (
      <WrfAlert severity="info" role="status" title="Waiting for a block" data-testid="pending-send" sx={sx}>
        Your last transfer was accepted and is not in a block yet. You can send again once it is, usually within a few minutes. {note}
      </WrfAlert>
    );
  case 'overdue':
    return (
      <WrfAlert severity="warning" role="alert" title="Still no answer about your last transfer" data-testid="pending-send" sx={sx}>
        It may still go through. Check {lookAt} first. You can send again if you need to.
      </WrfAlert>
    );
  case 'passed':
    return (
      <WrfAlert severity="info" role="status" title="Your last transfer most likely went through" data-testid="pending-send" sx={sx} dismissible onDismiss={onDismiss}>
        This account has moved on since you sent it. Check {lookAt} before you send again.
      </WrfAlert>
    );
  default: return null;
  }
}
