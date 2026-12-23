import React, { useEffect, useState } from 'react';
import { primaryDeep } from '../../theme/tokens';

const BACKGROUND = '#0F172A';
const TEXT = '#F1F5F9';

const RetryButton: React.FC<{ onRetry: () => void; busy?: boolean }> = ({ onRetry, busy = false }) => (
  <button
    type="button"
    onClick={onRetry}
    disabled={busy}
    style={{
      minHeight: 36, padding: '0 14px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.2)',
      background: primaryDeep, color: '#FFFFFF', fontSize: 13, fontWeight: 600, cursor: busy ? 'default' : 'pointer',
    }}
  >
    {busy ? 'Trying…' : 'Try again'}
  </button>
);

/**
 * A message in the middle of the map. The map tiles are light in both themes, so it brings its own solid background.
 * Only the box takes the pointer: the map around it can still be moved.
 */
export const MapNotice: React.FC<{ failed?: boolean; onRetry?: () => void; children: React.ReactNode }> = ({ failed = false, onRetry, children }) => (
  <div style={{ position: 'absolute', inset: 0, zIndex: 1001, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, pointerEvents: 'none' }}>
    <div
      role={failed ? 'alert' : 'status'}
      style={{
        pointerEvents: 'auto', maxWidth: 320, padding: '14px 18px', borderRadius: 10, textAlign: 'center', fontSize: 14, lineHeight: 1.5,
        color: TEXT, background: BACKGROUND, border: '1px solid rgba(255,255,255,0.2)',
      }}
    >
      <div>{children}</div>
      {onRetry && <div style={{ marginTop: 10 }}><RetryButton onRetry={onRetry} /></div>}
    </div>
  </div>
);

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;

/** How long ago the list was read, in whole minutes or hours. */
export function readAgo(readAt: number, now: number): string {
  const minutes = Math.floor((now - readAt) / 60_000);
  if (minutes < 1) return 'less than a minute ago';
  return minutes < 60 ? count(minutes, 'minute') : count(Math.floor(minutes / 60), 'hour');
}

/** Stations read earlier stay on the map when a newer list can't be loaded; this says how old they are. */
export const OldStationsNote: React.FC<{ readAt: number; onRetry: () => void; busy: boolean }> = ({ readAt, onRetry, busy }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div
      data-testid="old-stations-note"
      style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, width: 'fit-content', maxWidth: 420, marginTop: 6, padding: '6px 10px',
        borderRadius: 8, fontSize: 13, color: TEXT, background: BACKGROUND, border: '1px solid rgba(255,255,255,0.2)',
      }}
    >
      <span role="status">A newer station list can&apos;t be loaded right now. This one was loaded {readAgo(readAt, now)}.</span>
      <RetryButton onRetry={onRetry} busy={busy} />
    </div>
  );
};
