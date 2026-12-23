import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { WrfCard } from '../components/DesignSystem';
import { ScarcityRuleText } from '../components/PoP/ScarcityRulePanel';
import CoverageGap from '../components/weatherStory/CoverageGap';
import { useForecasterThemeVars } from './publicForecastersShared';
import './PublicForecastersPage.css';
import './CoverageGaps.css';
import { STATION_SETUP_PATH } from '../config/setupPaths';

/**
 * Where stations are scarce: the text under the "Coverage gaps" view of /map (WeatherMapPage; epic 17 "fill the gap"). Shows today's multiplier per cell, never a
 * promised payout: a new station raises its own cell's count, so the table also shows the cell with one more.
 *
 * The map and the rule are the chain's own data-scarcity bonus (core4#28, ADR 2026-10-23-3563, answer A1), read
 * once by the page, for the map and this text, from the public GET /api/weather/coverage-zones (the backend's proxy of core4
 * GET /network/scarcity). Cells are the payout's ~2 degree grid: nothing finer than a cell centre and a station
 * count is shown, and the visitor's own location is never asked for. This text adds no rule and no bonus of its own.
 */
export default function CoverageGaps({ scarcity }) {
  const themeVars = useForecasterThemeVars();
  const ready = scarcity.state === 'ready';
  // Counts and multipliers only: no position leaves this file. The first tile is an example, not a cell of the map.
  const cells = useMemo(() => (ready
    ? [{ stationCount: 0 }, ...scarcity.zones.slice(0, 8).map(({ stationCount, rewardMultiplier }) => ({ stationCount, rewardMultiplier }))]
    : []), [ready, scarcity]);
  return (
    <div className="public-read-page fc-page cov-page" data-testid="public-coverage" style={themeVars}>
      <header className="fc-head">
        <div>
          <h2 className="cov-title">Where stations are scarce</h2>
          <p className="fc-lede" data-testid="coverage-lede">
            The chain gives a reward multiplier to stations in grid cells that have few stations, so coverage grows
            where it is missing. The map above is read from the chain: each shaded cell has at least one active
            registered station and shows today&apos;s multiplier for that cell; an empty cell has none. It is not a
            promise of payout: it changes as stations join or leave, and a station you add counts toward its own cell.
          </p>
        </div>
      </header>

      <WrfCard component="section" aria-label="Data scarcity multiplier" className="fc-section cov-card">
        <ScarcityRuleText result={scarcity} cellMap={false} />
      </WrfCard>

      <section className="cov-try" aria-label="Try adding a station">
        <CoverageGap cells={cells} rule={ready ? scarcity.rule : null} loading={scarcity.state === 'loading'} error={scarcity.state === 'unavailable'} />
        {ready && <p className="cov-note">Tile 1 is an example of an empty cell. The other tiles show station counts from the map, not where they are.</p>}
      </section>

      <WrfCard component="section" aria-label="Add a station" className="fc-section cov-card">
        <h2 className="cov-h2">Add a station in an empty cell</h2>
        <p className="cov-line">
          Have a home weather station? <Link to={STATION_SETUP_PATH}>Connect it</Link> with your wallet. It is counted in
          its cell once it is registered on chain.
        </p>
        <p className="cov-note" data-testid="coverage-privacy">
          Cells are the grid the payout uses (size above). This view shows a cell centre and a station count only,
          never a station&apos;s position, and it does not ask where you are.
        </p>
      </WrfCard>
    </div>
  );
}
