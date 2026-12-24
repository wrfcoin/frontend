import React from 'react';
import { WrfAlert, WrfCard } from '../DesignSystem';
import WeatherIcon from './WeatherIcon';
import { clockNote, placeClock, rainText, runLabel, stepsAhead, windText, worldDays, worldRows } from './worldForecastModel';

const degrees = v => (v === null ? '—' : `${v}°`);

function Head({ title, sub }) {
  return <><h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>{title}</h2><span className="pf-section-sub">{sub}</span></>;
}

/** The forecast for a place outside the United States: values of NOAA's world model at the nearest model point. */
export default function WorldForecast({ forecast, cell, nowMs }) {
  const clock = placeClock(cell, forecast.timeZone);
  const steps = stepsAhead(forecast, nowMs);
  const [next] = steps;
  if (!next) return <WrfAlert severity="info" role="alert">The world forecast is too old to show right now. Please try again later.</WrfAlert>;
  const rows = worldRows(steps, clock);
  const { distanceKm, overWater } = forecast.point;

  return (
    <div data-testid="world-forecast">
      {forecast.old && (
        <WrfAlert severity="warning" role="status" className="pf-world-old">
          This forecast is {Math.floor(forecast.ageHours)} hours old. A newer one has not arrived yet.
        </WrfAlert>
      )}
      <section className="pf-hero" aria-label="Next forecast step">
        <h2 className="pf-sr">Next forecast step</h2>
        <div className="pf-hero__main">
          <div>
            <p className="pf-hero__temp">{rows[0].temperature ?? '—'}<span className="pf-hero__unit">°C</span></p>
            <p className="pf-hero__cond">{rows[0].day} {rows[0].time}<span className="pf-hero__tag">forecast</span></p>
            <p className="pf-hero__sub">From a computer model, not measured at this place.</p>
          </div>
        </div>
        <dl className="pf-hero__stats">
          <div><dt><WeatherIcon name="wind" size={14} />Wind</dt><dd>{windText(next)}</dd></div>
          <div><dt><WeatherIcon name="drop" size={14} />Rain or snow</dt><dd>{rainText(next.rainMm)}<span className="pf-hero__tag">3 hours</span></dd></div>
        </dl>
      </section>

      <WrfCard component="section" aria-label="Where this forecast is for" className="pf-section">
        <p className="pf-world-point" data-testid="world-point">
          <WeatherIcon name="pin" size={16} />
          <span>
            <strong>The forecast point is {distanceKm < 1 ? 'less than 1' : `about ${Math.round(distanceKm)}`} km from the place you chose{overWater ? ', over water' : ''}.</strong>{' '}
            The model&apos;s points are up to 28 km apart, so in mountains and on coasts the weather can differ clearly.
          </span>
        </p>
      </WrfCard>

      <WrfCard component="section" aria-label="Next 24 hours" className="pf-section" noPadding header={<Head title="Next 24 hours" sub="Every 3 hours" />}>
        <table className="pf-world-table">
          <thead><tr><th scope="col">Time</th><th scope="col">°C</th><th scope="col">Rain or snow</th><th scope="col">Wind</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.key}><th scope="row"><span>{r.day}</span> {r.time}</th><td>{degrees(r.temperature)}</td><td>{r.rain}</td><td>{r.wind}</td></tr>
            ))}
          </tbody>
        </table>
      </WrfCard>

      <WrfCard component="section" aria-label="5-day outlook" className="pf-section" noPadding header={<Head title="5-day outlook" sub="High / low, total rain, strongest wind" />}>
        <ul className="pf-world-days">
          {worldDays(steps, clock).map(d => (
            <li key={d.key}>
              <div><strong>{d.day}</strong> <span className="pf-world-dim">{d.date}</span>{d.part ? <div className="pf-world-dim">{d.part} only</div> : null}</div>
              <div className="pf-world-temps">{degrees(d.high)} <span>/ {degrees(d.low)}</span></div>
              <div className="pf-world-fact"><WeatherIcon name="drop" size={14} title="Rain or snow" />{d.rain}</div>
              <div className="pf-world-fact"><WeatherIcon name="wind" size={14} title="Wind" />{d.wind}</div>
            </li>
          ))}
        </ul>
      </WrfCard>

      <p className="pf-attribution">
        Forecast data: NOAA GFS, run of {runLabel(forecast.runTime)}. Rounded by WRFCoin; NOAA does not run or endorse this page.{' '}
        {clockNote(clock)} Snow is counted as melted water.
      </p>
    </div>
  );
}
