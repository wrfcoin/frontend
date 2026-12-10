import { Link } from 'react-router-dom';
import { WrfCard } from '../components/DesignSystem';
import ScarcityRulePanel from '../components/PoP/ScarcityRulePanel';
import { useForecasterThemeVars } from './publicForecastersShared';
import './PublicForecastersPage.css';
import './PublicCoveragePage.css';

/**
 * Where a new station is paid more (/coverage; epic 17 "fill the gap").
 *
 * The map and the rule are the chain's own data-scarcity bonus (core4#28, ADR 2026-10-23-3563, answer A1), read
 * by ScarcityRulePanel from the public GET /api/weather/coverage-zones (the backend's proxy of core4
 * GET /network/scarcity). Cells are the payout's ~2 degree grid: nothing finer than a cell centre and a station
 * count is shown, and the visitor's own location is never asked for. This page adds no rule and no bonus of its own.
 */
export default function PublicCoveragePage() {
  const themeVars = useForecasterThemeVars();
  return (
    <div className="public-read-page fc-page cov-page" data-testid="public-coverage" style={themeVars}>
      <header className="fc-head">
        <div>
          <h1>Where a new station is paid more</h1>
          <p className="fc-lede">
            The chain pays a bonus to stations in grid cells that have few stations, so coverage grows where it is
            missing. The map below is read from the chain: each shaded cell has at least one active registered
            station; an empty cell has none.
          </p>
        </div>
      </header>

      <WrfCard component="section" aria-label="Data scarcity bonus" className="fc-section cov-card">
        <ScarcityRulePanel />
      </WrfCard>

      <WrfCard component="section" aria-label="Add a station" className="fc-section cov-card">
        <h2 className="cov-h2">Add a station in an empty cell</h2>
        <p className="cov-line">
          Have a home weather station? <Link to="/connect-station">Connect it</Link> with your wallet. It is counted in
          its cell once it is registered on chain.
        </p>
        <p className="cov-note" data-testid="coverage-privacy">
          Cells are the grid the payout uses (size above). This page shows a cell centre and a station count only,
          never a station&apos;s position, and it does not ask where you are.
        </p>
      </WrfCard>
    </div>
  );
}
