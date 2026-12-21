import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';

let stations;
let snapshots;
await jest.unstable_mockModule('../../../hooks/api/useWeatherQueries', () => ({
  useWeatherStations: () => stations,
  useWeatherStationSnapshots: () => snapshots,
}));
await jest.unstable_mockModule('react-countup', () => ({ default: ({ end }) => <>{end}</> }));
const ImpactScore = (await import('../ImpactScore')).default;
afterEach(cleanup);

const station = { id: 's1', name: 'S', status: 'live' };
const snapshot = extra => ({
  station, observations: [], quality: null, earnings: null, submissions: [], ...extra,
});
const ok = data => ({ data, isLoading: false, isError: false });
const metric = label => screen.getByText(label, { selector: '.metric-label' })
  .closest('.impact-metric-card').querySelector('.metric-value').textContent;

describe('impact card claims', () => {
  it('shows Loading before anything is read', () => {
    stations = { isLoading: true, isError: false };
    snapshots = { isLoading: false, isError: false };
    render(<ImpactScore />);
    expect(metric('Stations Online')).toBe('Loading');
    expect(metric('Live Readings')).toBe('Loading');
    expect(screen.queryByText('Bronze Tier')).toBeNull();
  });

  it('shows Unavailable when the station list cannot be read', () => {
    stations = { isLoading: false, isError: true };
    snapshots = { isLoading: false, isError: false };
    render(<ImpactScore />);
    expect(metric('Stations Online')).toBe('Unavailable');
    expect(metric('Average Quality')).toBe('Unavailable');
    expect(screen.getByRole('alert')).toHaveTextContent('unavailable');
  });

  it('keeps the last reading, labelled stale, when a refresh fails', () => {
    stations = { data: [station], isLoading: false, isError: true };
    snapshots = ok([snapshot({})]);
    render(<ImpactScore />);
    expect(metric('Stations Online')).toBe('1');
    expect(screen.getByRole('status')).toHaveTextContent('Stale');
  });

  it('does not count a failed observation read as zero readings', () => {
    stations = ok([station]);
    snapshots = ok([snapshot({ observationsUnavailable: true })]);
    render(<ImpactScore />);
    expect(metric('Live Readings')).toBe('Unavailable');
    expect(metric('Stations Online')).toBe('1');
  });

  it('keeps a real zero and says quality is unknown when there is none', () => {
    stations = ok([station]);
    snapshots = ok([snapshot({ observationsUnavailable: false })]);
    render(<ImpactScore />);
    expect(metric('Live Readings')).toBe('0');
    expect(metric('Average Quality')).toBe('Unknown');
  });
});
