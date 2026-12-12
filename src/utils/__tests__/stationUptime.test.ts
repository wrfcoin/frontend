import { describe, expect, it } from '@jest/globals';
import { normalizeStationUptime, uptimeLine } from '../stationUptime';

const w = (days: number, sampled: number, seen: number) => ({
  days, hoursSampled: sampled, hoursWithReading: seen, hoursWithoutReading: sampled - seen, hoursNotSampled: days * 24 - sampled,
});
const body = (w7: unknown, w30: unknown, status = 'ok') => ({ status, windows: [w7, w30], note: 'x', source: 'backend-sampler' });

describe('normalizeStationUptime', () => {
  it('reads the backend answer', () => {
    expect(normalizeStationUptime(body(w(7, 160, 150), w(30, 700, 650)))).toEqual({ status: 'ok', windows: [w(7, 160, 150), w(30, 700, 650)] });
  });

  it('passes no_samples through, and treats an empty 30-day window as no_samples', () => {
    expect(normalizeStationUptime({ status: 'no_samples', windows: [] })).toEqual({ status: 'no_samples' });
    expect(normalizeStationUptime(body(w(7, 0, 0), w(30, 0, 0)))).toEqual({ status: 'no_samples' });
  });

  it('never trusts counts it cannot read or that do not add up', () => {
    for (const bad of [
      null, 'x', {}, { status: 'ok' }, { status: 'ok', windows: 'x' },
      body(w(7, 160, 150), null),
      body({ ...w(7, 160, 150), hoursWithoutReading: 3 }, w(30, 700, 650)),
      body({ ...w(7, 160, 150), hoursNotSampled: 0 }, w(30, 700, 650)),
      body({ ...w(7, 160, 150), hoursSampled: -1 }, w(30, 700, 650)),
      body({ ...w(7, 160, 150), hoursSampled: 1.5 }, w(30, 700, 650)),
      body(w(7, 160, 150), w(30, 700, 650), 'weird'),
    ]) {
      expect(normalizeStationUptime(bad)).toEqual({ status: 'not_available' });
    }
  });
});

describe('uptimeLine', () => {
  it('says counts and a whole-number share, rounded down', () => {
    expect(uptimeLine(w(7, 160, 150))).toBe('7 days: 150 of 160 checked hours had a reading (93%), 10 without');
    expect(uptimeLine(w(30, 3, 2))).toBe('30 days: 2 of 3 checked hours had a reading (66%), 1 without');
    expect(uptimeLine(w(7, 0, 0))).toBe('7 days: no hourly checks yet');
    // Float trap: (29 / 100) * 100 = 28.999…; the share must still read 29%.
    expect(uptimeLine(w(7, 100, 29))).toBe('7 days: 29 of 100 checked hours had a reading (29%), 71 without');
    for (let seen = 0; seen <= 168; seen += 1) {
      expect(uptimeLine(w(7, 168, seen))).toContain(`(${Math.floor((seen * 100) / 168)}%)`);
    }
  });
});
