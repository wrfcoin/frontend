import { clockNote, placeClock, readWorldForecast, rainText, stepsAhead, windText, worldDays, worldRows, type WorldForecast, type WorldStep } from '../worldForecastModel';

const HOUR = 3_600_000;
const RUN = Date.UTC(2026, 11, 23, 12);
const step = (hour: number, more: Partial<WorldStep> = {}): WorldStep => ({ validTime: new Date(RUN + hour * HOUR).toISOString(), temperatureC: hour, windKmh: 10, windFromDegrees: 0, rainMm: hour === 0 ? null : 1, ...more });
const all = Array.from({ length: 41 }, (_, i) => step(i * 3));
const forecast: WorldForecast = { source: 'NOAA GFS', runTime: new Date(RUN).toISOString(), ageHours: 5, old: false, point: { distanceKm: 7.2, overWater: false }, steps: all };

const japan = placeClock('35.7,139.7', 'Asia/Tokyo');
const utc = placeClock('0.0,0.0', null);
const times = (cell: string, zone: string | null, steps = all.slice(1)) => worldRows(steps, placeClock(cell, zone), 3).map(r => r.time);

it('uses the clocks of the place, not the sun: Spain, western China, India', () => {
  expect(times('40.4,-3.7', 'Europe/Madrid')).toEqual(['16:00', '19:00', '22:00']);
  expect(times('39.5,76.0', 'Asia/Shanghai')).toEqual(['23:00', '02:00', '05:00']);
  expect(times('28.6,77.2', 'Asia/Kolkata')).toEqual(['20:30', '23:30', '02:30']);
  expect(clockNote(placeClock('-34.6,-58.4', 'America/Argentina/Buenos_Aires'))).toBe('Times are local time at this place (America/Argentina/Buenos Aires).');
});

it('follows a change to summer time', () => {
  const at = (iso: string) => step(0, { validTime: iso });
  expect(times('40.4,-3.7', 'Europe/Madrid', [at('2027-03-28T00:00:00Z'), at('2027-03-28T03:00:00Z')])).toEqual(['01:00', '05:00']);
});

it('uses the sun and says so without a zone or with one the browser does not know, also at the date line', () => {
  expect(['35.7,139.7', '0.0,0.0', '0.0,-7.4', '0.0,-60.0', '0.0,179.9', '0.0,-179.9'].map(c => placeClock(c, null).offset)).toEqual([9, 0, 0, -4, 12, -12]);
  for (const zone of [null, undefined, 'Not/AZone']) expect(clockNote(placeClock('0.0,-30.1', zone))).toBe('Times follow the sun at this place (UTC−2); the clocks there can differ.');
  expect(times('0.0,-30.1', null)).toEqual(['13:00', '16:00', '19:00']);
});

it('drops the steps that are over', () => {
  expect(stepsAhead(forecast, RUN + 5 * HOUR)[0].validTime).toBe('2026-12-23T18:00:00.000Z');
  expect(stepsAhead(forecast, RUN + 200 * HOUR)).toEqual([]);
});

it('shows 24 hours in the time of the place', () => {
  const rows = worldRows(all.slice(1), japan);
  expect(rows).toHaveLength(8);
  expect(rows[0]).toMatchObject({ day: 'Thu', time: '00:00', temperature: 3, rain: '1.0 mm', wind: 'N 10 km/h' });
});

it('counts a step at midnight to the day before, and says which hours a part of a day covers', () => {
  const days = worldDays(all.slice(1), japan); // from 21:00 on Dec 23 at the place
  expect(days.map(d => [d.date, d.part, d.rain])).toEqual([
    ['Dec 23', '21:00–24:00', '1.0 mm'], ['Dec 24', null, '8.0 mm'], ['Dec 25', null, '8.0 mm'], ['Dec 26', null, '8.0 mm'], ['Dec 27', null, '8.0 mm'], ['Dec 28', '00:00–21:00', '7.0 mm'],
  ]);
  expect(days[1]).toMatchObject({ high: 27, low: 6, wind: '10 km/h' });
});

it('puts a step into the day that has most of its hours', () => {
  const days = worldDays(all.slice(1), placeClock('28.6,77.2', 'Asia/Kolkata')); // steps end at 20:30, 23:30, 02:30
  expect(days.slice(0, 3).map(d => [d.date, d.part, d.rain])).toEqual([['Dec 23', '17:30–23:30', '2.0 mm'], ['Dec 24', null, '8.0 mm'], ['Dec 25', null, '8.0 mm']]);
});

it('gives no total and no high for a day with a missing value', () => {
  const [day] = worldDays([step(3), step(6, { rainMm: null, temperatureC: null, windKmh: null })], utc);
  expect(day).toMatchObject({ rain: '—', high: null, low: null, wind: '—' });
});

it('writes rain and wind', () => {
  expect([null, 0, 0.06, 0.1, 9.94, 12.4, -1, NaN, Infinity].map(rainText)).toEqual(['—', '0 mm', '0 mm', '0.1 mm', '9.9 mm', '12 mm', '—', '—', '—']);
  expect(windText({ windKmh: 12.4, windFromDegrees: 350 })).toBe('N 12 km/h');
  expect(windText({ windKmh: 12.4, windFromDegrees: 0 })).toBe('N 12 km/h');
  expect(windText({ windKmh: 12.4, windFromDegrees: 360 })).toBe('N 12 km/h');
  expect(windText({ windKmh: 12.4, windFromDegrees: -90 })).toBe('12 km/h');
  expect(windText({ windKmh: 12.4, windFromDegrees: 361 })).toBe('12 km/h');
  expect(windText({ windKmh: 12.4, windFromDegrees: null })).toBe('12 km/h');
  expect(windText({ windKmh: 12.4, windFromDegrees: NaN })).toBe('12 km/h');
  expect(windText({ windKmh: null, windFromDegrees: null })).toBe('—');
  expect(windText({ windKmh: -5, windFromDegrees: 90 })).toBe('—');
  expect(windText({ windKmh: NaN, windFromDegrees: 90 })).toBe('—');
});

it('handles malformed cell in placeClock', () => {
  expect(placeClock('bad', null).offset).toBe(0);
});

it('refuses an answer in another shape', () => {
  expect(readWorldForecast(forecast)).toBe(forecast);
  expect(readWorldForecast({ ...forecast, ageHours: 0, steps: [step(3, { windFromDegrees: 0 })] })).not.toBeNull();
  expect(readWorldForecast({ ...forecast, ageHours: 0, steps: [step(3, { windFromDegrees: 360 })] })).not.toBeNull();
  const badCases = [
    null,
    {},
    { ...forecast, steps: undefined },
    { ...forecast, point: null },
    { ...forecast, runTime: 'x' },
    { ...forecast, ageHours: -1 },
    { ...forecast, old: 'false' },
    { ...forecast, point: { distanceKm: -0.5, overWater: false } },
    { ...forecast, steps: [{}] },
    { ...forecast, steps: [step(3, { temperatureC: NaN })] },
    { ...forecast, steps: [step(3, { temperatureC: '10' as unknown as number })] },
    { ...forecast, steps: [step(3, { windKmh: -2 })] },
    { ...forecast, steps: [step(3, { windFromDegrees: -90 })] },
    { ...forecast, steps: [step(3, { windFromDegrees: 361 })] },
    { ...forecast, steps: [step(3, { rainMm: -0.5 })] },
    { ...forecast, steps: [step(3, { windFromDegrees: Infinity })] },
  ];
  for (const bad of badCases) expect(readWorldForecast(bad)).toBeNull();
});
