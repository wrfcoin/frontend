/** @jest-environment jsdom */
/**
 * frontend#415 review: the dashboard WeatherMap (NewDashboard) fell back to the
 * online green for any status other than online/degraded/offline, so a
 * registered, stale or unknown station looked healthy. It now uses the shared
 * presentation table for the marker colour and the popup badge.
 */
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';

const GREEN = '#22C55E';
const AMBER = '#F59E0B';
const SLATE = '#94A3B8';

let stations = [];
let isError = false;

await jest.unstable_mockModule('../../../hooks/api/useWeatherQueries', () => ({
  useWeatherStationsWithCoords: () => ({ data: stations, isLoading: false, isError }),
  useWeatherStations: () => ({ data: isError ? undefined : stations, isLoading: false, isError }),
  useWeatherStationSnapshots: () => ({ data: undefined, isLoading: false }),
}));

await jest.unstable_mockModule('react-leaflet', () => {
  const Element = ({ children }) => React.createElement('div', null, children);
  return {
    MapContainer: Element,
    TileLayer: Element,
    Circle: () => null,
    Popup: Element,
    useMap: () => ({ zoomIn: () => undefined, zoomOut: () => undefined }),
    Marker: ({ icon, children }) =>
      React.createElement('div', { 'data-testid': 'marker', 'data-html': icon.options.html }, children),
  };
});

const { default: WeatherMap } = await import('../WeatherMap');
const { default: StationCarousel } = await import('../StationCarousel');

const at = (id, status) => ({ id, name: `Station ${id}`, latitude: 46.8, longitude: -92.1, status });

function markerFills() {
  return screen
    .getAllByTestId('marker')
    .map((node) => (node.getAttribute('data-html') ?? '').match(/fill="(#[0-9A-Fa-f]{6})"/)?.[1]);
}

afterEach(() => cleanup());

describe('dashboard WeatherMap station status', () => {
  it('colours live green, stale amber, registered and unknown slate', () => {
    stations = [at('a', 'live'), at('b', 'stale'), at('c', 'registered'), at('d', 'unknown')];
    render(<WeatherMap />);
    expect(markerFills()).toEqual([GREEN, AMBER, SLATE, SLATE]);
  });

  it('labels the popup badge Online, Stale, Registered (no recent data) and Status unknown', () => {
    stations = [at('a', 'live'), at('b', 'stale'), at('c', 'registered'), at('d', 'unknown')];
    render(<WeatherMap />);
    for (const label of ['Online', 'Stale', 'Registered (no recent data)', 'Status unknown']) {
      expect(screen.getAllByText(label).some((node) => node.className.includes('status-badge'))).toBe(true);
    }
    expect(screen.queryByText('offline')).toBeNull();
    expect(screen.queryByText('Offline')).toBeNull();
  });
});

describe.each([['map', WeatherMap], ['carousel', StationCarousel]])('dashboard %s when the station list cannot be read', (_name, Card) => {
  afterEach(() => { isError = false; });
  it('says so, and never that there are no stations', () => {
    stations = [];
    isError = true;
    const { container } = render(<Card />);
    expect(screen.getByRole('alert').textContent).toMatch(/could not be loaded/);
    expect(screen.queryByText(/No stations connected/)).toBeNull();
    expect(container.querySelector('.count-number')?.textContent ?? '—').toBe('—');
  });
  it('an empty list that was read still says there are none', () => {
    stations = [];
    render(<Card />);
    expect(screen.getByText(/No stations connected yet/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
