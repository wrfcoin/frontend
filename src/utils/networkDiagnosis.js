/**
 * Shared network diagnosis rules and sync-stage explainer, aligned with
 * WRFCoin Desktop (`src/sync.ts`, `src/operator.tsx`) and Mobile
 * (`lib/features/network_nodes/domain/network_diagnosis.dart`) so all three
 * apps use identical plain-English language for chain 888 and 111.
 */

export const SYNC_EXPLAINER = [
  {
    label: 'Downloading blocks',
    detail: 'Catching up to a rolling peer download target. The remaining count can move as peers announce newer blocks.',
  },
  {
    label: 'Finality scheduled',
    detail: 'Before the scheduled BFT activation block, a zero BFT finalized height is normal and expected.',
  },
  {
    label: 'Finality unknown',
    detail: 'No raw BFT height is available (for example, /metrics is unreadable). Fallback heights are never shown as finalized.',
  },
  {
    label: 'Finality paused',
    detail: 'New blocks are arriving while BFT finality stands still. Treat newer blocks as unsettled until finality advances.',
  },
  {
    label: 'Finality lag',
    detail: 'The tip is more than 3 blocks ahead of BFT finality. Watch subsequent readings for the gap to close.',
  },
  {
    label: 'Stale data',
    detail: 'Either the reading itself or the newest block is over 5 minutes old. Refresh before relying on heights.',
  },
  {
    label: 'Clock mismatch',
    detail: 'The reading timestamp is ahead of your local clock. Check system time before trusting block ages.',
  },
  {
    label: 'No peers',
    detail: 'The node reports zero connected peers. Check outbound connectivity and seed reachability.',
  },
];

/**
 * Classify a single node/status snapshot into a shared diagnosis label and hint.
 * Accepts partial snapshots; missing fields never fabricate zeros.
 */
export function diagnoseNode(sample, nowMs = Date.now(), error = '') {
  if (error === 'Connecting to peers' || error === 'Waiting for genesis') {
    return {
      label: error,
      tone: 'warn',
      hint: error === 'Connecting to peers'
        ? 'No connected peers reported yet. Check the seed address and outbound connectivity.'
        : 'Block one has not been verified yet. No height is accepted until genesis matches.',
    };
  }
  if (error) {
    return {
      label: error,
      tone: 'bad',
      hint: error === 'Wrong network'
        ? 'Verify the expected chain ID and pinned genesis hash.'
        : 'Check API reachability and retry when available.',
    };
  }
  if (!sample) {
    return { label: 'Disconnected', tone: 'unknown', hint: 'No snapshot has been read yet.' };
  }
  if (sample.final && Number.isSafeInteger(sample.bftActivation) && sample.bftActivation > sample.tip) {
    return {
      label: 'Inconsistent data',
      tone: 'bad',
      hint: 'Finality signal conflicts with the local BFT activation schedule.',
    };
  }
  if (sample.sync === 'stalled' || sample.sync === 'validation_halted') {
    return {
      label: 'Sync stopped',
      tone: 'bad',
      hint: `Downloader reports ${sample.sync}. Check node logs before restarting.`,
    };
  }
  if (Number.isFinite(sample.at) && sample.at > nowMs) {
    return {
      label: 'Clock mismatch',
      tone: 'warn',
      hint: 'Check system time and read the snapshot again.',
    };
  }
  const readingAgeSec = Number.isFinite(sample.at) ? Math.max(0, (nowMs - sample.at) / 1000) : 0;
  const blockAgeSec = Number.isFinite(sample.age) ? sample.age + readingAgeSec : NaN;
  if (readingAgeSec > 300 || (Number.isFinite(blockAgeSec) && blockAgeSec > 300)) {
    return {
      label: 'Stale data',
      tone: 'warn',
      hint: readingAgeSec > 300
        ? 'This snapshot is over five minutes old. Refresh before relying on these heights.'
        : 'The newest block is over five minutes old. Check peer sync and producer activity.',
    };
  }
  if (sample.peers === 0) {
    return {
      label: 'No peers',
      tone: 'warn',
      hint: 'Zero connected peers reported. Check outbound connectivity.',
    };
  }
  if (
    (sample.sync === 'downloading' || sample.sync === 'discovering') &&
    Number.isSafeInteger(sample.target) &&
    sample.target > sample.tip
  ) {
    const remaining = sample.target - sample.tip;
    return {
      label: 'Catching up',
      tone: 'warn',
      hint: `${remaining.toLocaleString('en-US')} ${remaining === 1 ? 'block' : 'blocks'} to the current download target.`,
    };
  }
  if (sample.ready === false) {
    return {
      label: 'Node not ready',
      tone: 'warn',
      hint: 'The node readiness check has not passed yet.',
    };
  }
  if (!sample.final && sample.bftReadable && Number.isSafeInteger(sample.bftActivation)) {
    if (sample.bftActivation > sample.tip) {
      return {
        label: 'Finality scheduled',
        tone: 'ok',
        hint: `BFT activation is scheduled at block ${sample.bftActivation.toLocaleString('en-US')}. A zero reading is expected before then.`,
      };
    }
    return {
      label: 'Awaiting finality',
      tone: 'warn',
      hint: 'The chain reached the scheduled activation height, but the raw BFT gauge is still zero.',
    };
  }
  if (!sample.final) {
    return {
      label: 'Finality unknown',
      tone: 'unknown',
      hint: sample.bftReadable
        ? 'The raw BFT height is zero. Wait for a finality signal before relying on new blocks.'
        : 'No raw BFT height is available. Check access to /metrics.',
    };
  }
  if (sample.finalityPaused) {
    return {
      label: 'Finality paused',
      tone: 'warn',
      hint: 'New blocks are arriving while BFT finality stands still. Treat newer blocks as unsettled.',
    };
  }
  if (sample.tip - sample.final > 3) {
    return {
      label: 'Finality lag',
      tone: 'warn',
      hint: `BFT finality is ${(sample.tip - sample.final).toLocaleString('en-US')} blocks behind the tip.`,
    };
  }
  return {
    label: 'Tracking',
    tone: 'ok',
    hint: 'Tip and BFT finality are close.',
  };
}
