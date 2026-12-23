import React from 'react';
import { Link } from 'react-router-dom';
import { useHeadingFromHash } from '../hooks/useHeadingFromHash';
import { useForecasterThemeVars } from './publicForecastersShared';
import PublicForecastCheckPage from './PublicForecastCheckPage';
import PublicForecastersPage from './PublicForecastersPage';
import PublicForecastSkillPage from './PublicForecastSkillPage';
import './PublicForecastersPage.css';
import './PublicForecastResultsPage.css';

const PARTS = [
  { id: 'accuracy', name: 'How close were the forecasts?', Part: PublicForecastCheckPage },
  { id: 'forecasters', name: 'Who made them?', Part: PublicForecastersPage },
  { id: 'research', name: 'Research', Part: PublicForecastSkillPage },
];

/**
 * Forecast results (/forecasters): how close forecasts came, who made them, and published research. /forecast-check
 * and /forecast-skill lead to their heading. The three measure different things, so no figure is carried from one to
 * another: the research result belongs to one computer model, never to a forecaster in the list.
 */
export default function PublicForecastResultsPage() {
  const themeVars = useForecasterThemeVars();
  useHeadingFromHash(PARTS.map(part => part.id));
  return (
    <div className="public-read-page fc-page fr-page" data-testid="forecast-results" data-heading-page style={themeVars}>
      <h1>Forecast results</h1>
      <nav className="fr-links" aria-label="On this page">
        {PARTS.map(part => <Link key={part.id} className="fc-guide" to={`/forecasters#${part.id}`}>{part.name}</Link>)}
      </nav>
      {PARTS.map(({ id, name, Part }) => (
        <section key={id} className="fr-part" aria-labelledby={id}>
          <h2 id={id} tabIndex={-1}>{name}</h2>
          <Part />
        </section>
      ))}
    </div>
  );
}
