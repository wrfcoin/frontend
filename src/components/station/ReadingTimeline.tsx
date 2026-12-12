import React, { useEffect, useState } from 'react';
import { Box, Typography } from '@mui/material';
import { lookupPublicBlock } from '../../services/publicBlock';
import { heldAt, isPaidRow, shortId, type StationRewardTrailView, type TrailRow } from '../../utils/stationRewardTrail';

type View = Extract<StationRewardTrailView, { status: 'ok' }>;
type State = 'Done' | 'Waiting' | 'Failed';
const colors = {
  Done: { light: '#166534', dark: '#4ade80' },
  Waiting: { light: '#92400e', dark: '#fbbf24' },
  Failed: { light: '#991b1b', dark: '#fca5a5' },
};

function Step({ title, state, children }: { title: string; state: State; children: React.ReactNode }) {
  return (
    <Box component="li" sx={{ listStyle: 'none', display: 'grid', gap: 0.25, py: 1,
      borderBottom: '1px solid', borderColor: 'divider', gridTemplateColumns: { xs: '1fr auto', sm: '160px 1fr auto' } }}>
      <Typography variant="body2" fontWeight={650}>{title}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ gridColumn: { xs: '1 / -1', sm: '2' }, gridRow: { xs: 2, sm: 1 } }}>
        {children}
      </Typography>
      <Typography variant="body2" sx={{ color: theme => colors[state][theme.palette.mode], gridRow: 1, gridColumn: { xs: 2, sm: 3 } }}>{state}</Typography>
    </Box>
  );
}

// Mount for one selected payment only. An explorer block proves visibility of totals, never the payee.
function Explorer({ height }: { height: number }) {
  const [visible, setVisible] = useState<boolean | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lookupPublicBlock(height, controller.signal).then(result => {
      if (!controller.signal.aborted) setVisible(result.kind === 'ok' && !!result.value.rewards.stations?.count
        && result.value.rewards.stations.totalBaseUnits !== null);
    }).catch(() => { if (!controller.signal.aborted) setVisible(false); });
    return () => controller.abort();
  }, [height]);
  return (
    <Step title="Explorer" state={visible ? 'Done' : 'Waiting'}>
      {visible ? <a style={{ color: 'inherit' }} href={`/explore/block/${height}`}>View block totals · #{height}</a>
        : visible === false ? 'Block totals unavailable. Refresh to try again.' : 'Checking block totals…'}
    </Step>
  );
}

function payment(row: TrailRow | undefined, isOwner: boolean): [State, string] {
  if (!row) return ['Waiting', 'Check again after the reveal.'];
  const held = heldAt(row);
  if (isPaidRow(row)) {
    return ['Done', `${row.amountWrf} WRF in block #${row.steps.settled.height}. Credited to the owner.`];
  }
  switch (held?.step.reason) {
    case 'zero_amount': return ['Failed', 'The reward amount was zero. Check the next reading.'];
    // Advice about the station's setup is for its owner; a visitor gets the fact only.
    case 'provenance_not_reward_eligible': return ['Failed', isOwner ? 'Reading source is ineligible. Check station registration.' : 'Reading source is ineligible.'];
    case 'no_reward_record': return ['Waiting', 'No reward record yet. Check again after another block.'];
    case 'reward_not_finalized':
    case 'block_not_finalized': return ['Waiting', 'Payment is not final. Check again after another block.'];
    case 'account_missing':
    case 'account_credit_short': return ['Waiting', 'Wallet credit unconfirmed. Refresh to check again.'];
    case 'block_not_found_in_scan_window':
    case 'block_scan_incomplete': return ['Waiting', 'The block search could not confirm payment. Retry later.'];
    default: return ['Waiting', 'Payment evidence unavailable. Refresh to retry.'];
  }
}

/** `isOwner`: the signed-in wallet owns this station. Advice about the station's setup is for the owner only. */
export default function ReadingTimeline({ view, limit, isOwner = false }: { view: View; limit: number; isOwner?: boolean }) {
  const [selected, select] = useState('');
  const rows = view.rows.slice(0, limit);
  const pending = view.pending;
  const windowSize = pending ? pending.expiresAt - pending.committedAt : null;
  const choices = [
    ...(pending ? [{ id: 'pending', label: `Commit #${pending.committedAt} · awaiting reveal` }] : []),
    ...rows.map(r => ({ id: r.commitId, label: `Reading #${r.readingHeight ?? '?'} · ${shortId(r.commitId)}` })),
  ];
  const current = choices.find(c => c.id === selected) ?? choices[0];
  const row = rows.find(r => r.commitId === current?.id);
  const votes = row?.timeline?.votes;
  const observed = row?.timeline?.observedAt;
  const [state, message] = payment(row, isOwner);
  const paidHeight = state === 'Done' && row?.steps.settled.height;
  return (
    <Box data-testid="reading-timeline">
      {view.pendingEnabled !== false && view.pendingAvailable === false && <Typography variant="body2">Pending commits unavailable. Refresh to retry.</Typography>}
      {!current ? (
        <Typography variant="body2">
          {isOwner
            ? 'No readings found in this scan. Check station registration and the station connection, then refresh.'
            : 'No readings found in this scan.'}
        </Typography>
      ) : (
        <>
          {choices.length > 1 && (
            <Box component="select" aria-label="Choose a reading" value={current.id} onChange={e => select(e.target.value)}
              sx={{ p: 1, width: { xs: '100%', sm: 'auto' }, maxWidth: '100%', color: 'text.primary', bgcolor: 'background.paper', borderRadius: 1 }}>
              {choices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Box>
          )}
          <Box component="ol" aria-label="Reading timeline" sx={{ m: 0, p: 0, mt: 1 }}>
            <Step title="Reading received" state={row ? 'Done' : 'Waiting'}>
              {observed ? `Observed ${new Date(observed * 1000).toISOString().slice(0, 19).replace('T', ' ')} UTC`
                : row ? 'Reading found on chain.' : 'Only the commitment is visible so far.'}
            </Step>
            <Step title="Committed" state="Done">
              {row ? 'The reveal matched its commitment.' : `Committed in block #${pending?.committedAt}.`}
            </Step>
            <Step title="Revealed" state={row ? 'Done' : 'Waiting'}>
              {row ? 'The chain accepted the reveal within its window.'
                : `The station has until block #${pending?.expiresAt} to reveal (${windowSize}-block window). Check again after that block.`}
            </Step>
            <Step title="Attester votes" state={votes?.reached || paidHeight ? 'Done' : 'Waiting'}>
              {votes ? `${votes.approvals} of ${votes.quorum} approvals · ${votes.rejections} rejection${votes.rejections === 1 ? '' : 's'}.${votes.reached ? '' : ' Check again after another block.'}`
                : paidHeight ? 'Vote counts unavailable. Payment confirms approval.'
                : row ? 'Vote counts unavailable. Check the payment record below.' : 'Wait for the reveal.'}
            </Step>
            <Step title="Block inclusion" state={row?.readingHeight ? 'Done' : 'Waiting'}>
              {row?.readingHeight ? `Included in block #${row.readingHeight}.` : 'Check again for the reveal block.'}
            </Step>
            <Step title="Reward payment" state={state}>{message}</Step>
            {paidHeight ? <Explorer key={paidHeight} height={paidHeight} />
              : <Step title="Explorer" state="Waiting">Block totals need a confirmed payment block.</Step>}
          </Box>
          {!view.windowComplete && <Typography variant="caption">The scan covered only part of the recent history.</Typography>}
        </>
      )}
    </Box>
  );
}
