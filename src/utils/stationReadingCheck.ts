/**
 * "Is my station reading right?": parse GET /api/stations/<alias>/reading-check (backend
 * station-reading-check.ts) and put it in plain words. The backend answers only for the wallet that
 * owns the station. A finding or check this app cannot read is dropped rather than guessed.
 */

export type ReadingVariable = 'temperature_c' | 'humidity_pct' | 'pressure_hpa';
export type Certainty = 'very_likely' | 'likely' | 'possible';

export type ReadingFinding = { from: number; to: number; certainty: Certainty } & (
  | { kind: 'outdoor_sensor_silent'; readings: number }
  | { kind: 'dew_point_above_temperature'; readings: number; largestExcessC: number }
  | { kind: 'jump_and_back'; variable: ReadingVariable; usual: number; jumpedTo: number }
  | { kind: 'stuck_value'; variable: ReadingVariable; value: number; hours: number; referenceStation: string; referenceChange: number }
  | { kind: 'no_daily_rhythm'; days: number; swing: number; referenceStation: string; referenceSwing: number }
  /** hours > 0: this station's day runs later than the reference's; < 0: earlier. */
  | { kind: 'daily_rhythm_shifted'; days: number; hours: number; referenceStation: string }
);

const CHECK_LABEL = {
  outdoor_sensor_silent: 'outdoor sensor still reporting',
  dew_point: 'dew point against temperature',
  temperature_jump: 'sudden temperature jumps',
  pressure_jump: 'sudden pressure jumps',
  temperature_stuck: 'stuck temperature',
  humidity_stuck: 'stuck humidity',
  pressure_stuck: 'stuck pressure',
  temperature_daily_rhythm: 'temperature rising and falling with the day',
} as const;
export type CheckName = keyof typeof CHECK_LABEL;

const REASON_LABEL = {
  not_reported: 'we have no such readings from this station',
  not_enough_readings: 'not enough readings yet',
  no_hourly_history: 'no hourly comparison with a National Weather Service station yet',
  no_clear_days: 'too few days this week with a clear difference between day and night',
} as const;
export type NotCheckedReason = keyof typeof REASON_LABEL;

export type StationReadingCheckView =
  | {
      status: 'ok'; readings: number; from: number; to: number;
      findings: ReadingFinding[]; checked: CheckName[];
      notChecked: Array<{ check: CheckName; reason: NotCheckedReason }>;
      /** The backend reported something this app version does not understand. */
      unreadFindings: boolean;
    }
  | { status: 'no_recent_reading' };

const NWS_ID_RE = /^[A-Z0-9]{3,6}$/;
const MAX_EPOCH_S = 8_640_000_000_000;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCheck = (v: unknown): v is CheckName => typeof v === 'string' && Object.keys(CHECK_LABEL).includes(v);
const isReason = (v: unknown): v is NotCheckedReason => typeof v === 'string' && Object.keys(REASON_LABEL).includes(v);
const isVariable = (v: unknown): v is ReadingVariable => v === 'temperature_c' || v === 'humidity_pct' || v === 'pressure_hpa';

function spanOf(v: Record<string, unknown>): { from: number; to: number } | null {
  const from = num(v.from);
  const to = num(v.to);
  return from === null || to === null || from <= 0 || to < from || to > MAX_EPOCH_S ? null : { from, to };
}

function findingOf(v: unknown): ReadingFinding | null {
  if (!isObj(v)) return null;
  const span = spanOf(v);
  const certainty = v.certainty === 'very_likely' || v.certainty === 'likely' || v.certainty === 'possible' ? v.certainty : null;
  if (span === null || certainty === null) return null;
  const base: { from: number; to: number; certainty: Certainty } = { ...span, certainty };
  const readings = num(v.readings);
  if (v.kind === 'outdoor_sensor_silent') return readings === null ? null : { ...base, kind: v.kind, readings };
  if (v.kind === 'dew_point_above_temperature') {
    const largestExcessC = num(v.largestExcessC);
    return readings === null || largestExcessC === null ? null : { ...base, kind: v.kind, readings, largestExcessC };
  }
  const referenceStation = typeof v.referenceStation === 'string' && NWS_ID_RE.test(v.referenceStation) ? v.referenceStation : null;
  if (v.kind === 'no_daily_rhythm' || v.kind === 'daily_rhythm_shifted') {
    const days = num(v.days);
    if (days === null || referenceStation === null) return null;
    if (v.kind === 'daily_rhythm_shifted') {
      const hours = num(v.hours);
      return hours === null || hours === 0 ? null : { ...base, kind: v.kind, days, hours, referenceStation };
    }
    const swing = num(v.swing);
    const referenceSwing = num(v.referenceSwing);
    return swing === null || referenceSwing === null ? null : { ...base, kind: v.kind, days, swing, referenceStation, referenceSwing };
  }
  if (!isVariable(v.variable)) return null;
  if (v.kind === 'jump_and_back') {
    const usual = num(v.usual);
    const jumpedTo = num(v.jumpedTo);
    return usual === null || jumpedTo === null ? null : { ...base, kind: v.kind, variable: v.variable, usual, jumpedTo };
  }
  if (v.kind === 'stuck_value') {
    const value = num(v.value);
    const hours = num(v.hours);
    const referenceChange = num(v.referenceChange);
    return value === null || hours === null || referenceChange === null || referenceStation === null
      ? null : { ...base, kind: v.kind, variable: v.variable, value, hours, referenceStation, referenceChange };
  }
  return null;
}

/** Throws on a body this app cannot read, so the page says "unavailable" rather than "nothing wrong". */
export function normalizeStationReadingCheck(raw: unknown): StationReadingCheckView {
  if (!isObj(raw)) throw new Error('reading check: unreadable response');
  if (raw.status === 'no_recent_reading') return { status: 'no_recent_reading' };
  const span = spanOf(raw);
  const readings = num(raw.readings);
  if (raw.status !== 'ok' || span === null || readings === null
    || !Array.isArray(raw.findings) || !Array.isArray(raw.checked) || !Array.isArray(raw.notChecked)) {
    throw new Error('reading check: unreadable response');
  }
  const findings = raw.findings.map(findingOf).filter((f): f is ReadingFinding => f !== null);
  return {
    status: 'ok', ...span, readings, findings,
    unreadFindings: findings.length !== raw.findings.length,
    checked: raw.checked.filter(isCheck),
    notChecked: raw.notChecked.flatMap(n => (isObj(n) && isCheck(n.check) && isReason(n.reason) ? [{ check: n.check, reason: n.reason }] : [])),
  };
}

const NAME: Record<ReadingVariable, string> = { temperature_c: 'temperature', humidity_pct: 'humidity', pressure_hpa: 'pressure' };
const amount = (variable: ReadingVariable, value: number) => (
  variable === 'temperature_c' ? `${((value * 9) / 5 + 32).toFixed(1)}°F (${value.toFixed(1)}°C)`
    : variable === 'humidity_pct' ? `${value.toFixed(0)}%` : `${value.toFixed(1)} hPa`);
const change = (variable: ReadingVariable, value: number) => (
  variable === 'temperature_c' ? `${((value * 9) / 5).toFixed(1)}°F (${value.toFixed(1)}°C)`
    : variable === 'humidity_pct' ? `${value.toFixed(0)} points` : `${value.toFixed(1)} hPa`);

export const CERTAINTY_LABEL: Record<Certainty, string> = {
  very_likely: 'Very likely a sensor problem',
  likely: 'Likely a sensor problem',
  possible: 'Possibly a sensor problem',
};

/** What was seen, what it was compared with, and what to try. */
export function describeFinding(f: ReadingFinding): { title: string; seen: string; tryThis: string } {
  switch (f.kind) {
  case 'outdoor_sensor_silent':
    return {
      title: 'No outdoor temperature',
      seen: `The last ${f.readings} readings have a pressure but no temperature. This station did send temperature before.`,
      tryThis: 'Check the outdoor sensor\'s batteries and its distance from the console.',
    };
  case 'dew_point_above_temperature':
    return {
      title: 'Dew point above temperature',
      seen: `In ${f.readings} readings the dew point is above the air temperature, by up to ${change('temperature_c', f.largestExcessC)}. That cannot happen in real air.`,
      tryThis: 'Check the temperature and humidity sensor for damp or dirt, or replace it.',
    };
  case 'jump_and_back':
    return {
      title: `Sudden ${NAME[f.variable]} jump`,
      seen: `The ${NAME[f.variable]} went from about ${amount(f.variable, f.usual)} to ${amount(f.variable, f.jumpedTo)} and back within half an hour, compared with your readings just before and after.`,
      tryThis: f.variable === 'temperature_c'
        ? 'If it happens again, look for reflected sun, a vent or a sprinkler near the sensor, or a weak battery.'
        : 'If it happens again, restart the console and check its power.',
    };
  case 'stuck_value':
    return {
      title: `The ${NAME[f.variable]} has not changed`,
      seen: `It has read ${amount(f.variable, f.value)} for about ${f.hours} hours. In that time National Weather Service station ${f.referenceStation} changed by ${change(f.variable, f.referenceChange)}.`,
      tryThis: f.variable === 'pressure_hpa'
        ? 'Restart the console and check that it is still sending new readings.'
        : 'Check the outdoor sensor for ice, dirt or a weak battery, and that the console is still sending new readings.',
    };
  case 'no_daily_rhythm':
    return {
      title: 'The temperature does not follow the day',
      seen: `On ${f.days} of the last 7 days it moved by only about ${change('temperature_c', f.swing)} between day and night. At National Weather Service station ${f.referenceStation} it was about ${change('temperature_c', f.referenceSwing)}.`,
      tryThis: 'Check that this is the outdoor sensor and that it hangs in open air, not indoors or in a closed box. Right beside water, small changes can be normal.',
    };
  case 'daily_rhythm_shifted': {
    const hours = Math.abs(f.hours);
    return {
      title: 'The warm part of the day comes at the wrong time',
      seen: `On ${f.days} of the last 7 days the temperature rose and fell about ${hours} ${hours === 1 ? 'hour' : 'hours'} ${f.hours > 0 ? 'later' : 'earlier'} than at National Weather Service station ${f.referenceStation}.`,
      tryThis: 'Check the date, time and time zone on the console or computer that sends the readings. Also check for a heater, vent or late sun near the sensor.',
    };
  }
  }
}

/** "stuck humidity, dew point against temperature (we have no such readings from this station)", one line per reason. */
export function notCheckedLines(view: Extract<StationReadingCheckView, { status: 'ok' }>): string[] {
  return (Object.keys(REASON_LABEL) as NotCheckedReason[]).flatMap((reason) => {
    const names = view.notChecked.filter(n => n.reason === reason).map(n => CHECK_LABEL[n.check]);
    return names.length ? [`${names.join(', ')} (${REASON_LABEL[reason]})`] : [];
  });
}
export const checkedLine = (checked: CheckName[]) => checked.map(c => CHECK_LABEL[c]).join(', ');
