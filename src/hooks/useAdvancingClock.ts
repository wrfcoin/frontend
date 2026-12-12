import { useEffect, useState } from 'react';

/**
 * A clock value that moves on by itself every `intervalMs`, so anything computed from it (a reading's age, whether
 * a reading is stamped in the future) changes even when the data does not. The station page reads it once and
 * hands the same value to every part that needs the time, so they all agree.
 */
export function useAdvancingClock(now: () => number = Date.now, intervalMs = 30_000): number {
  const [nowMs, setNowMs] = useState(() => now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(now()), intervalMs);
    return () => clearInterval(id);
  }, [now, intervalMs]);
  return nowMs;
}
