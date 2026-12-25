/**
 * View-model helpers for the world forecast (NOAA's GFS model), shown where the National Weather Service has no
 * forecast. Pure: the clock is passed in, and a value the model did not give stays null.
 *
 * Shape of GET /weather/world/<cell> (one step every 3 hours, rain is the amount of the 3 hours that end there):
 */
export interface WorldStep {
  validTime: string;
  temperatureC: number | null;
  windKmh: number | null;
  /** Where the wind comes from, in degrees. Null in calm air and at the poles, where there is no such direction. */
  windFromDegrees: number | null;
  rainMm: number | null;
}
export interface WorldForecast {
  source: string;
  /** Such as "Europe/Madrid"; null on the open sea. */
  timeZone?: string | null;
  runTime: string;
  ageHours: number;
  /** The newest run is late: the page says how old the forecast is. */
  old: boolean;
  point: { distanceKm: number; overWater: boolean | null };
  steps: WorldStep[];
}
export interface WorldRow { key: string; day: string; time: string; temperature: number | null; wind: string; rain: string }
export interface WorldDay { key: string; day: string; date: string; high: number | null; low: number | null; rain: string; wind: string; part: string | null }

const HOUR_MS = 3_600_000;
const STEP_HOURS = 3;
const HALF_STEP = STEP_HOURS / 2;
const DASH = '—';
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** The clock at the place: its time zone, or on the open sea the sun (15 degrees are one hour). */
export interface PlaceClock { zone: string | null; offset: number; at: (ms: number) => Date }

/** `at` gives a Date whose UTC fields are the time at the place, so summer time changes are followed. */
export function placeClock(cell: string, timeZone: string | null | undefined): PlaceClock {
  const lon = Number(cell?.split(',')[1]);
  const offset = Number.isFinite(lon) ? Math.round(lon / 15) + 0 : 0;
  if (timeZone) {
    try {
      const format = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
      const at = (ms: number) => {
        const p = Object.fromEntries(format.formatToParts(ms).map(x => [x.type, Number(x.value)]));
        return new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute));
      };
      return { zone: timeZone, offset, at };
    } catch { /* a zone this browser does not know */ }
  }
  return { zone: null, offset, at: ms => new Date(ms + offset * HOUR_MS) };
}

export function clockNote({ zone, offset }: PlaceClock): string {
  return zone
    ? `Times are local time at this place (${zone.replace(/_/g, ' ')}).`
    : `Times follow the sun at this place (UTC${offset < 0 ? '−' : '+'}${Math.abs(offset)}); the clocks there can differ.`;
}

const present = (values: (number | null)[]): number[] => values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
const pad = (n: number) => String(n).padStart(2, '0');
/** 4.5 is "04:30"; a step can reach a little into the next day, which is cut here. */
const hourText = (h: number) => { const v = Math.min(24, Math.max(0, h)); return `${pad(Math.floor(v))}:${pad(Math.round((v % 1) * 60))}`; };
const whole = (v: number) => Math.round(v) + 0;

export function rainText(mm: number | null): string {
  if (mm === null || !Number.isFinite(mm) || mm < 0) return DASH;
  if (mm < 0.1) return '0 mm';
  return mm < 10 ? `${mm.toFixed(1)} mm` : `${Math.round(mm)} mm`;
}

export function windText(step: Pick<WorldStep, 'windKmh' | 'windFromDegrees'>): string {
  if (step.windKmh === null || !Number.isFinite(step.windKmh) || step.windKmh < 0) return DASH;
  const bearing = step.windFromDegrees;
  const from = bearing === null || !Number.isFinite(bearing) || bearing < 0 || bearing > 360
    ? ''
    : `${COMPASS[Math.round(bearing / 45) % 8]} `;
  return `${from}${Math.round(step.windKmh)} km/h`;
}

/** The steps that are not over yet. */
export function stepsAhead(forecast: WorldForecast, nowMs: number): WorldStep[] {
  return forecast.steps.filter(s => Date.parse(s.validTime) >= nowMs);
}

const clockTime = (at: Date) => `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}`;

/** The next 24 hours, one row per step. */
export function worldRows(steps: WorldStep[], clock: PlaceClock, limit = 8): WorldRow[] {
  return steps.slice(0, limit).map(s => {
    const at = clock.at(Date.parse(s.validTime));
    return {
      key: s.validTime,
      day: WEEKDAY[at.getUTCDay()],
      time: clockTime(at),
      temperature: s.temperatureC === null ? null : whole(s.temperatureC),
      wind: windText(s),
      rain: rainText(s.rainMm),
    };
  });
}

/**
 * One card per day. A step belongs to the day in which most of its 3 hours fall. A day with steps missing at its
 * start or end says which hours it covers, and a day with a gap has no rain total.
 */
export function worldDays(steps: WorldStep[], clock: PlaceClock): WorldDay[] {
  const days = new Map<string, { step: WorldStep; middle: number }[]>();
  for (const step of steps) {
    const at = clock.at(Date.parse(step.validTime) - HALF_STEP * HOUR_MS);
    const key = at.toISOString().slice(0, 10);
    days.set(key, [...(days.get(key) ?? []), { step, middle: at.getUTCHours() + at.getUTCMinutes() / 60 }]);
  }
  return [...days].map(([key, list]) => {
    const date = new Date(`${key}T00:00:00Z`);
    const temperatures = present(list.map(e => e.step.temperatureC));
    const rain = present(list.map(e => e.step.rainMm));
    const winds = present(list.map(e => e.step.windKmh));
    const first = list[0].middle;
    const last = list[list.length - 1].middle;
    const all = temperatures.length === list.length;
    return {
      key,
      day: WEEKDAY[date.getUTCDay()],
      date: `${MONTH[date.getUTCMonth()]} ${date.getUTCDate()}`,
      high: all ? whole(Math.max(...temperatures)) : null,
      low: all ? whole(Math.min(...temperatures)) : null,
      rain: rainText(rain.length === list.length ? rain.reduce((a, b) => a + b, 0) : null),
      wind: winds.length === list.length ? `${Math.round(Math.max(...winds))} km/h` : DASH,
      // A whole day has a step whose middle is in its first 3 hours and one in its last 3.
      part: first >= STEP_HOURS || last < 24 - STEP_HOURS ? `${hourText(first - HALF_STEP)}–${hourText(last + HALF_STEP)}` : null,
    };
  });
}

/** "23 Dec, 12:00 UTC" */
export function runLabel(runTime: string): string {
  const at = new Date(runTime);
  return `${at.getUTCDate()} ${MONTH[at.getUTCMonth()]}, ${pad(at.getUTCHours())}:00 UTC`;
}

const nullableFinite = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isFinite(v));
const validBearing = (v: unknown): v is number | null => nullableFinite(v) && (v === null || (v >= 0 && v <= 360));

/** A shape this page can show, or null. */
export function readWorldForecast(data: unknown): WorldForecast | null {
  const f = data as WorldForecast | null;
  const ok = f && typeof f.runTime === 'string' && Number.isFinite(Date.parse(f.runTime))
    && Number.isFinite(f.ageHours) && f.ageHours >= 0
    && typeof f.old === 'boolean'
    && Number.isFinite(f.point?.distanceKm) && f.point.distanceKm >= 0
    && Array.isArray(f.steps) && f.steps.every(s => s && typeof s.validTime === 'string' && Number.isFinite(Date.parse(s.validTime))
      && nullableFinite(s.temperatureC)
      && nullableFinite(s.windKmh) && (s.windKmh === null || s.windKmh >= 0)
      && validBearing(s.windFromDegrees)
      && nullableFinite(s.rainMm) && (s.rainMm === null || s.rainMm >= 0));
  return ok ? f : null;
}
