import { useEffect, useRef, useState } from 'react';
import { variables, series } from '../data/forecastComparison/validate';
import ComparisonChart from './ComparisonChart';

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6, useGrouping: false });
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 4, signDisplay: 'exceptZero' });
const value = (n, unit, signed = false) => n === null ? 'Unavailable'
  : `${signed && n > 0 ? '+' : ''}${number.format(n)}${unit === 'deg' ? '°' : ' ' + unit}`;
const tally = (n, word, plural = word + 's') => `${n} ${n === 1 ? word : plural}`;
const utc = time => <time dateTime={time}>{time.slice(0, -1).replace('T', ' ')} UTC</time>;
const statuses = {
  matched: 'Matched', missing: 'Missing', held: 'Held', late: 'Late evidence', calm: 'Calm · direction undefined',
};

function Summary({ report, slice }) {
  const { unit, matched, total, reference_mae: baseline } = slice;
  return (
    <section aria-label="All airports">
      <div className="fa-line cmp-heading">
        <h2>All airports · {matched} of {total} matched</h2>
        <span>Baseline MAE · {report.reference.id} · <b>{value(baseline, unit)}</b></span>
      </div>
      {matched === 0 && <p role="status">No matched cases. Scores and skill are unavailable.</p>}
      <div className="cmp-scores">
        {slice.scores.map((score, i) => (
          <article key={report.methods[i].id} className={`fa-result cmp-series-${i + 2}`}>
            <h3>{report.methods[i].id}</h3>
            <dl className="cmp-stats">
              <div><dt>MAE</dt><dd>{value(score.mae, unit)}</dd></div>
              <div><dt>Signed bias</dt><dd>{value(score.bias, unit, true)}</dd></div>
              <div><dt>Skill</dt><dd>{score.skill === null ? 'Unavailable' : percent.format(score.skill)}</dd></div>
            </dl>
            <p>vs. baseline · {tally(score.wins, 'win')} · {tally(score.ties, 'tie')} · {tally(score.losses, 'loss', 'losses')}</p>
          </article>
        ))}
      </div>
      <p>Lower mean absolute error (MAE) is better. {baseline === 0
        ? 'Skill is unavailable because the baseline has zero error.'
        : 'Positive skill means lower error than the baseline. Negative skill means higher error.'}</p>
      <p>{slice.variable === 'direction10'
        ? 'Wind comes from the indicated direction, clockwise from north. Signed bias wraps from −180° up to 180° (exclusive). A forecast of 359° against 1° is −2°. Lines break at north. Calm has no direction.'
        : 'Bias is forecast minus observation. A positive value means the forecast was higher on average.'}</p>
    </section>
  );
}

function CaseTable({ rows, names, title, unit }) {
  return (
    <table className="cmp-table" role="table">
      <caption>{title} · All times UTC</caption>
      <thead role="rowgroup">
        <tr role="row">{['Target / deadline', 'Status', ...names].map((name, i) =>
          <th key={i} scope="col" role="columnheader">{name}</th>)}</tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map(row => (
          <tr key={row.target_utc} role="row">
            <th scope="row" role="rowheader">
              <span>Target </span>{utc(row.target_utc)}<br /><span>Deadline </span>{utc(row.cutoff_utc)}
            </th>
            <td role="cell">{statuses[row.status]}</td>
            {series(row).map((n, i) => (
              <td role="cell" key={i}><span aria-hidden>{names[i]}</span>{value(n, unit)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Timeline({ rows, names, title, unit }) {
  const [index, setIndex] = useState(0);
  const row = rows[index];
  const values = series(row);
  return (
    <>
      <div className="cmp-legend">
        {names.map((name, i) => (
          <div key={i} className={`cmp-series-${i}`}>
            <span>{name}</span><strong>{value(values[i], unit)}</strong>
          </div>
        ))}
      </div>
      {rows.some(item => item.status === 'matched')
        ? <ComparisonChart rows={rows} title={title} unit={unit} index={index} onSelect={setIndex} />
        : <p>No matched observations for this airport.</p>}
      <div className="fa-line cmp-target" aria-live="polite">
        <span>Target · {utc(row.target_utc)}</span>
        <strong>{statuses[row.status]}</strong>
        <span>Deadline · {utc(row.cutoff_utc)}</span>
      </div>
      {rows.length > 1 && (
        <label className="cmp-slider">Inspect target
          <input type="range" min="0" max={rows.length - 1} value={index}
            aria-valuetext={row.target_utc + ' ' + statuses[row.status]} onChange={event => setIndex(Number(event.target.value))} />
        </label>
      )}
    </>
  );
}

function AirportCases({ report, slice }) {
  const [selected, setSelected] = useState('');
  const [table, setTable] = useState(false);
  const airports = [...new Set(slice.cases.map(row => row.airport))].sort();
  const airport = airports.includes(selected) ? selected : airports[0];
  if (!airport) return <p>No airport cases supplied for this lead.</p>;
  const rows = slice.cases.filter(row => row.airport === airport);
  const names = ['Observed', 'Baseline', ...report.methods.map(method => method.id)];
  const title = `${airport} · ${variables[slice.variable].name} (${slice.unit === 'deg' ? '°' : slice.unit}) · ${slice.lead_hours} h lead`;
  return (
    <section className="fa-result cmp-cases" aria-label="Airport comparison">
      <div className="fa-line">
        <label>Airport
          <select value={airport} onChange={event => setSelected(event.target.value)}>
            {airports.map(id => <option key={id}>{id}</option>)}
          </select>
        </label>
        <div role="group" aria-label="Case view" className="fc-tabbar cp-views">
          <button type="button" className="fc-tab" aria-pressed={!table} onClick={() => setTable(false)}>Chart</button>
          <button type="button" className="fc-tab" aria-pressed={table} onClick={() => setTable(true)}>Table</button>
        </div>
      </div>
      <p>Airport selection changes the cases below. Scores above cover all airports.</p>
      {table
        ? <CaseTable rows={rows} names={names} title={title} unit={slice.unit} />
        : <Timeline key={title} rows={rows} names={names} title={title} unit={slice.unit} />}
      <p>Gaps mark excluded cases. Late evidence was unavailable before the deadline.</p>
    </section>
  );
}

export default function ComparisonResults({ report }) {
  const leads = [...new Set(report.slices.map(item => item.lead_hours))].sort((a, b) => a - b);
  const [lead, setLead] = useState(leads[0]);
  const [variable, setVariable] = useState('t2m');
  const first = useRef(null);
  useEffect(() => { first.current.focus(); }, []);
  const slice = report.slices.find(item => item.lead_hours === lead && item.variable === variable);
  return (
    <>
      <div className="fa-source">
        <div className="fa-line">
          <strong role="status">{report.source === 'synthetic' ? 'Fictional example' : 'Offline report'}</strong>
          <span>WRFComp · No live standings or payments</span>
        </div>
        <details>
          <summary>Sources and SHA-256 digests</summary>
          <p>Supplied evidence identifiers do not certify origin or timing.</p>
          <dl>
            <div><dt>Manifest</dt><dd><code>{report.manifest_sha256}</code></dd></div>
            {[report.truth, report.reference, ...report.methods].map((item, i) => (
              <div key={item.id}>
                <dt>{['Observation', 'Baseline', 'Method', 'Method'][i]} · {item.id}</dt><dd><code>{item.sha256}</code></dd>
              </div>
            ))}
          </dl>
        </details>
      </div>
      <div className="cmp-filters">
        <label>Variable
          <select ref={first} value={variable} onChange={event => setVariable(event.target.value)}>
            {Object.entries(variables).map(([id, info]) => <option key={id} value={id}>{info.name}</option>)}
          </select>
        </label>
        <label>Lead time
          <select value={lead} onChange={event => setLead(Number(event.target.value))}>
            {leads.map(hours => <option value={hours} key={hours}>{hours} h</option>)}
          </select>
        </label>
      </div>
      <p>Lead time runs from issue to target. Each case has its own submission deadline.</p>
      <Summary report={report} slice={slice} />
      <AirportCases report={report} slice={slice} />
    </>
  );
}
