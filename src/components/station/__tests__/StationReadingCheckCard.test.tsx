/**
 * @jest-environment jsdom
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import React from 'react';
import '@testing-library/jest-dom';
import { cleanup, render, screen } from '@testing-library/react';
import StationReadingCheckCard from '../StationReadingCheckCard';
import { normalizeStationReadingCheck } from '../../../utils/stationReadingCheck';
import { shouldAttachBearer } from '../../../services/apiClient/authScope';

afterEach(cleanup);

const T = 1_790_000_000;
/** The backend's answer for a collector station: humidity and dew point never arrive. */
const body = (over: Record<string, unknown> = {}) => ({
  status: 'ok', readings: 12, from: T - 3600, to: T - 60, findings: [],
  checked: ['outdoor_sensor_silent', 'temperature_jump', 'pressure_jump', 'temperature_stuck', 'pressure_stuck'],
  notChecked: [{ check: 'dew_point', reason: 'not_reported' }, { check: 'humidity_stuck', reason: 'not_reported' }],
  note: 'Advice for you only.', source: 'core4+nws', ...over,
});
const span = { from: T - 3600, to: T - 60 };
const FINDINGS = [
  { ...span, kind: 'outdoor_sensor_silent', readings: 7, certainty: 'very_likely' },
  { ...span, kind: 'dew_point_above_temperature', readings: 4, largestExcessC: 5, certainty: 'very_likely' },
  { ...span, kind: 'jump_and_back', variable: 'temperature_c', usual: 10, jumpedTo: 30, certainty: 'possible' },
  { ...span, kind: 'stuck_value', variable: 'pressure_hpa', value: 1001.3, hours: 14, referenceStation: 'KAAA', referenceChange: 7.8, certainty: 'likely' },
];
const show = (over?: Record<string, unknown>) => {
  render(<StationReadingCheckCard view={normalizeStationReadingCheck(body(over))} />);
  return screen.getByTestId('station-reading-check');
};

describe('StationReadingCheckCard', () => {
  it('nothing found: never says the station is right, and names what was not checked', () => {
    const card = show();
    expect(card).toHaveTextContent('Nothing looked wrong in the checks we could do.');
    expect(card).toHaveTextContent('Not checked: dew point against temperature, stuck humidity (we have no such readings from this station).');
    expect(card).toHaveTextContent('Shown only to you');
    expect(card).toHaveTextContent('does not change your rewards');
    expect(card).toHaveTextContent('a small steady error would not show up here');
  });

  it('each finding says what was compared, how sure it is and what to try', () => {
    const card = show({ findings: FINDINGS });
    expect(card).toHaveTextContent('Something looks off. This is advice, not a verdict.');
    expect(screen.getByTestId('station-reading-check-outdoor_sensor_silent')).toHaveTextContent('batteries');
    expect(screen.getByTestId('station-reading-check-dew_point_above_temperature')).toHaveTextContent('up to 9.0°F (5.0°C)');
    const jump = screen.getByTestId('station-reading-check-jump_and_back');
    expect(jump).toHaveTextContent('from about 50.0°F (10.0°C) to 86.0°F (30.0°C) and back');
    expect(jump).toHaveTextContent('Possibly a sensor problem');
    const stuck = screen.getByTestId('station-reading-check-stuck_value');
    expect(stuck).toHaveTextContent('1001.3 hPa for about 14 hours');
    expect(stuck).toHaveTextContent('station KAAA changed by 7.8 hPa');
    expect(card).not.toHaveTextContent('Nothing looked wrong');
  });

  it('a temperature that does not follow the day, or follows it at the wrong time', () => {
    const rhythm = { ...span, certainty: 'possible', days: 6, referenceStation: 'KAAA' };
    show({ findings: [{ ...rhythm, kind: 'no_daily_rhythm', swing: 0.5, referenceSwing: 10 }, { ...rhythm, kind: 'daily_rhythm_shifted', hours: -7 }] });
    const flat = screen.getByTestId('station-reading-check-no_daily_rhythm');
    expect(flat).toHaveTextContent('On 6 of the last 7 days it moved by only about 0.9°F (0.5°C) between day and night. At National Weather Service station KAAA it was about 18.0°F (10.0°C).');
    expect(flat).toHaveTextContent('not indoors');
    const shifted = screen.getByTestId('station-reading-check-daily_rhythm_shifted');
    expect(shifted).toHaveTextContent('about 7 hours earlier than at National Weather Service station KAAA');
    expect(shifted).toHaveTextContent('time zone');
    cleanup();
    show({ findings: [{ ...rhythm, kind: 'daily_rhythm_shifted', hours: 5 }] });
    expect(screen.getByTestId('station-reading-check-daily_rhythm_shifted')).toHaveTextContent('about 5 hours later than');
  });

  it('says why the daily rhythm was not checked', () => {
    expect(show({ notChecked: [{ check: 'temperature_daily_rhythm', reason: 'no_clear_days' }] }))
      .toHaveTextContent('Not checked: temperature rising and falling with the day (too few days this week with a clear difference between day and night).');
  });

  it('no data, no checks, a failure and an unknown finding are each said, never "nothing wrong"', () => {
    for (const view of [
      'unavailable' as const,
      normalizeStationReadingCheck({ status: 'no_recent_reading' }),
      normalizeStationReadingCheck(body({ checked: [] })),
      normalizeStationReadingCheck(body({ findings: [{ ...span, kind: 'something_new', certainty: 'likely' }] })),
    ]) {
      render(<StationReadingCheckCard view={view} />);
      expect(screen.getByTestId('station-reading-check')).not.toHaveTextContent('Nothing looked wrong');
      cleanup();
    }
  });
});

describe('normalizeStationReadingCheck', () => {
  it('refuses a body it cannot read', () => {
    for (const bad of [undefined, {}, { status: 'ok' }, body({ findings: 'none' }), body({ to: 'now' }), body({ notChecked: null })]) {
      expect(() => normalizeStationReadingCheck(bad)).toThrow();
    }
  });
  it('drops a finding with a missing number or a bad station id', () => {
    const v = normalizeStationReadingCheck(body({ findings: [{ ...FINDINGS[3], referenceStation: '<b>x</b>' }, { ...FINDINGS[2], usual: null },
      { ...span, kind: 'no_daily_rhythm', certainty: 'possible', days: 6, swing: 0.5, referenceStation: 'KAAA' },
      { ...span, kind: 'daily_rhythm_shifted', certainty: 'possible', days: 6, hours: 7, referenceStation: '<b>x</b>' }] }));
    expect(v).toMatchObject({ findings: [], unreadFindings: true });
  });
});

it('the wallet session token goes with this exact read only', () => {
  expect(shouldAttachBearer('GET', '/api/stations/st_0123456789ab/reading-check')).toBe(true);
  expect(shouldAttachBearer('POST', '/api/stations/st_0123456789ab/reading-check')).toBe(false);
  expect(shouldAttachBearer('GET', '/api/stations/st_0123456789ab/reading-check/x')).toBe(false);
});
