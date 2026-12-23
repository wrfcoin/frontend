import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import EnhancedWeatherMap from '../components/WeatherMapGL/EnhancedWeatherMap';
import { useScarcityRule } from '../hooks/useScarcityRule';
import CoverageGaps from './CoverageGaps';
import './WeatherMapPage.css';

const COVERAGE_HASH = '#coverage';
const VIEWS = [
  { key: 'stations', name: 'Stations', hash: '' },
  { key: 'coverage', name: 'Coverage gaps', hash: COVERAGE_HASH },
];

/**
 * The weather map (/map) with two views of one map: the stations, and the cells where stations are scarce.
 * /coverage leads to the second. Switching keeps the map where the visitor left it, so it changes the address in
 * place and does not navigate: a navigation would build a new map. A reload or a shared link opens the same view.
 */
export default function WeatherMapPage() {
  const { hash } = useLocation();
  const [view, setView] = useState(hash === COVERAGE_HASH ? 'coverage' : 'stations');
  const scarcity = useScarcityRule();
  const show = next => {
    setView(next.key);
    const { pathname, search } = globalThis.location;
    globalThis.history.replaceState(globalThis.history.state, '', `${pathname}${search}${next.hash}`);
  };
  return (
    <>
      <div className="wm-views" role="group" aria-label="Map view">
        {VIEWS.map(option => (
          <button key={option.key} type="button" className="wm-view" aria-pressed={view === option.key} onClick={() => show(option)}>{option.name}</button>
        ))}
      </div>
      <EnhancedWeatherMap view={view} scarcity={scarcity} />
      {view === 'coverage' && <CoverageGaps scarcity={scarcity} />}
    </>
  );
}
