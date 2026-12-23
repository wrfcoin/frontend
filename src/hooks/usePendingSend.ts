import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  dismissPendingSend, notePendingNonce, parsePendingSend, pendingSendOverdue, pendingSendSaved, pendingSendSnapshot,
  readPendingSend, subscribePendingSend,
} from '../services/walletCrypto/pendingSend';

/** A block is made about every 77 s. The passkey number route shares its hourly limit with sends, so read sparingly. */
export const PENDING_SEND_POLL_MS = 60_000;

/** overdue: the time limit is over and the chain, read after it, has still not moved. */
export type PendingSendView = 'none' | 'posted' | 'accepted' | 'overdue' | 'passed';

/**
 * The state of this wallet's last send, shared by every tab. While it waits, the account's number is read once a
 * minute (visible page only) with `readNonce`, which must be a stable function.
 */
export function usePendingSend(address: string | null, readNonce: (address: string) => Promise<string>) {
  const raw = useSyncExternalStore(subscribePendingSend, () => (address ? pendingSendSnapshot(address) : null), () => null);
  const send = parsePendingSend(raw);
  // The record whose number was read again, unchanged, after the time limit.
  const [checkedAfterLimit, setCheckedAfterLimit] = useState<string | null>(null);
  const reading = useRef(false);
  const waiting = send !== null && send.state !== 'passed';
  const overdue = waiting && checkedAfterLimit === raw;

  useEffect(() => {
    if (!address || !waiting || overdue) return undefined;
    let active = true;
    const check = async () => {
      const before = readPendingSend(address);
      if (reading.current || !before || document.visibilityState === 'hidden') return;
      reading.current = true;
      const late = pendingSendOverdue(before);
      try {
        const nonce = await readNonce(address);
        if (!active) return;
        const now = pendingSendSnapshot(address);
        if (now === raw && notePendingNonce(address, nonce)?.state !== 'passed' && late) setCheckedAfterLimit(raw);
      } catch { /* No answer: keep waiting and read again. */ } finally { reading.current = false; }
    };
    const onVisible = () => { void check(); };
    // A send from before this page was opened is read at once; one just posted waits for the first interval.
    const age = Date.now() - (readPendingSend(address)?.at ?? 0);
    if (age < 0 || age > PENDING_SEND_POLL_MS / 2) void check();
    const timer = setInterval(() => { void check(); }, PENDING_SEND_POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [address, raw, waiting, overdue, readNonce]);

  const dismiss = useCallback(() => { if (address) dismissPendingSend(address); }, [address]);
  const view: PendingSendView = !send ? 'none' : overdue ? 'overdue' : send.state;
  return { view, blocks: waiting && !overdue, saved: !address || pendingSendSaved(address), dismiss };
}
