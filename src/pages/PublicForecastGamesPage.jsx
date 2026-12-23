import React, { Suspense } from 'react';
import { Link, useLocation } from 'react-router-dom';
import lazy from '../routes/lazyImport';
import { useForecasterThemeVars } from './publicForecastersShared';
import './PublicForecastersPage.css';
import './PublicForecastGamesPage.css';

const WeeklyCompetition = lazy(() => import('./PublicCompetitionsPage'));
const ForecastDuels = lazy(() => import('./ForecastDuelsPage'));
const FriendChallenges = lazy(() => import('./FriendChallengesPage'));

const PARTS = [
  { hash: '', to: '/competitions', name: 'This week', Part: WeeklyCompetition },
  { hash: '#duels', to: '/competitions#duels', name: 'One-on-one', Part: ForecastDuels },
  { hash: '#challenges', to: '/competitions#challenges', name: 'With friends', Part: FriendChallenges },
];

/**
 * Forecast games (/competitions): this week's competition, one-on-one duels and challenges with friends. /duels and
 * /challenges lead to their part. Only the part on screen is loaded, code and data. The parts are links, so the Back
 * button moves between them.
 */
export default function PublicForecastGamesPage() {
  const themeVars = useForecasterThemeVars();
  const { hash } = useLocation();
  const shown = PARTS.find(part => part.hash === hash) ?? PARTS[0];
  return (
    <div className="public-read-page fc-page" data-testid="forecast-games" style={themeVars}>
      <h1 className="fg-title">Forecast games</h1>
      <nav className="fc-tabbar fg-parts" aria-label="Forecast games">
        {PARTS.map(part => (
          <Link key={part.name} to={part.to} className={`fc-tab${part === shown ? ' fc-tab--active' : ''}`} aria-current={part === shown ? 'page' : undefined}>{part.name}</Link>
        ))}
      </nav>
      <Suspense fallback={<p className="fc-count" role="status">Loading…</p>}><shown.Part /></Suspense>
    </div>
  );
}
