import React from 'react';
import { WrfBadge, WrfCard } from '../DesignSystem';

/**
 * Honest "what hardware runs what" summary card for /downloads, distilled from
 * WRFCoin Desktop's hardware guide (`src/hardware/`) and live build notes so
 * newcomers do not try to run a full node on underpowered hardware.
 */
export const HARDWARE_ROWS = [
  {
    component: 'Web wallet & explorer',
    memory: 'Any modern browser',
    storage: 'Minimal',
    notes: 'Lightest way to view blocks, check your wallet, and submit forecasts.',
    status: 'active',
    badge: 'Light',
  },
  {
    component: 'Android app (station)',
    memory: 'Android phone with barometer',
    storage: '~250 MB free',
    notes: 'Allow background battery exception so readings stay continuous.',
    status: 'active',
    badge: 'Light',
  },
  {
    component: 'Sync node (Linux / Windows)',
    memory: '4 GB RAM min (8 GB recommended)',
    storage: '20+ GB SSD growing with chain',
    notes: 'Needs steady outbound internet; inbound ports are optional.',
    status: 'info',
    badge: 'Moderate',
  },
  {
    component: 'WRFCoin Desktop (preview)',
    memory: '8 GB RAM recommended',
    storage: '2+ GB (+ optional local weather cache)',
    notes: 'CPU always works for verification; a WebGPU-capable GPU speeds up batch analog runs.',
    status: 'info',
    badge: 'Moderate',
  },
  {
    component: 'Building Core4 / Desktop from source',
    memory: '16 GB RAM recommended',
    storage: '30+ GB SSD',
    notes: 'Avoid compiling Rust on small boards or live node hosts (OOM risk).',
    status: 'warning',
    badge: 'Heavy',
  },
];

export default function HardwareExpectations() {
  return (
    <WrfCard
      component="section"
      className="dl-verify"
      data-testid="downloads-hardware-guide"
      aria-label="Hardware expectations"
      header={
        <>
          <h2>What hardware runs what</h2>
          <WrfBadge status="info" variant="count" label="Quick guide" />
        </>
      }
    >
      <p className="dl-secondary">
        Practical minimums so you pick the right tool before downloading or building. These are guidance ranges, not hard protocol gates.
      </p>
      <ul className="dl-plat">
        {HARDWARE_ROWS.map(row => (
          <li key={row.component} className="dl-hw-row">
            <span className="dl-os">
              <strong>{row.component}</strong>
              <span className="dl-small dl-muted"> · {row.memory} · {row.storage}</span>
              <span className="dl-small dl-secondary dl-hw-note">{row.notes}</span>
            </span>
            <WrfBadge status={row.status} variant="count" label={row.badge} />
          </li>
        ))}
      </ul>
    </WrfCard>
  );
}
