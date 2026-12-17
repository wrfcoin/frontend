import { useRef, useState } from 'react';
import { FileUp, FlaskConical, Thermometer } from 'lucide-react';
import { loadExample } from '../data/forecastAccuracy/example';
import { validReport } from '../data/forecastAccuracy/validateReport';
import './ForecastAccuracyReport.css';

const unavailable = 'Unavailable';
const number = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5 });
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumSignificantDigits: 5 });
const model = method => method ? `${method.name} ${method.release}` : unavailable;
const statusLabel = { held: 'Held', scored: 'Scored', missed: 'Missed' };

function Awards({ points }) {
  return (
    <dl className="fa-awards">
      <div><dt>Best</dt><dd>{points.best.toLocaleString('en-US')}</dd></div>
      <div><dt>Individual</dt><dd>{points.individual.toLocaleString('en-US')}</dd></div>
      <div><dt>Contribution</dt><dd>{points.contribution.toLocaleString('en-US')}</dd></div>
    </dl>
  );
}

function Metrics({ data }) {
  if (!data) return <p className="fa-empty">Accuracy and simulated points unavailable.</p>;
  return (
    <>
      <p className="fa-count">{data.matched_cases.toLocaleString('en-US')} matched {data.matched_cases === 1 ? 'case' : 'cases'}</p>
      <dl className="fa-metrics">
        <div><dt>MAE</dt><dd>{number.format(data.mae_c)} °C</dd></div>
        <div><dt>Matched baseline</dt><dd>{number.format(data.baseline_mae_c)} °C</dd></div>
        <div><dt>Signed bias</dt><dd>{data.bias_c > 0 ? '+' : ''}{number.format(data.bias_c)} °C</dd></div>
        <div><dt>Skill</dt><dd>{data.skill === null ? unavailable : percent.format(data.skill)}</dd></div>
      </dl>
      <h4>Simulated points</h4>
      <Awards points={data.points} />
    </>
  );
}

function Result({ row }) {
  const name = row.alias ?? row.person ?? model(row.method);
  return (
    <article className="fa-result" aria-label={name}>
      <div className="fa-line">
        <h3>{name}</h3>
        {row.status && <span className={`cp-pill fa-${row.status}`}>{statusLabel[row.status]}</span>}
      </div>
      {row.alias ? (
        <dl className="fa-attribution">
          <div><dt>Person</dt><dd>{row.person ?? unavailable}</dd></div>
          <div><dt>Model</dt><dd>{model(row.method)}</dd></div>
          <div><dt>Manual edit</dt><dd>{row.manual_edit === null ? unavailable : row.manual_edit ? 'Yes' : 'No'}</dd></div>
        </dl>
      ) : <p>{row.scored} scored · {row.held} held</p>}
      <Metrics data={row.metrics} />
      {row.method && (
        <details>
          <summary>Model SHA-256</summary>
          <code>{row.method.sha256}</code>
        </details>
      )}
    </article>
  );
}

function Report({ report }) {
  const [view, setView] = useState('Rounds');
  const [roundId, setRoundId] = useState(report.rounds[0]?.round_id);
  const round = view === 'Rounds' ? report.rounds.find(r => r.round_id === roundId) : null;
  const rows = view === 'People' ? report.people : view === 'Models' ? report.methods : round?.entries;
  return (
    <>
      <div className="fa-source">
        <div className="fa-line">
          <strong role="status">{report.source === 'synthetic' ? 'Synthetic example' : 'Pilot report'}</strong>
          <span>WRFComp · {report.schema}</span>
        </div>
        <p>{report.source === 'synthetic' ? 'Fictional results for practice.' : 'This local file identifies itself as a pilot report. Its source and scores are not independently verified.'} No WRF is paid.</p>
        <details>
          <summary>Evidence · SHA-256</summary>
          <dl>
            <dt>Evidence index</dt><dd><code>{report.manifest_sha256}</code></dd>
            {round && <>
              <dt>Round</dt><dd><code>{round.round_sha256}</code></dd>
              <dt>Seal</dt><dd><code>{round.seal_sha256}</code></dd>
              <dt>Observations</dt><dd><code>{round.truth_sha256 ?? unavailable}</code></dd>
            </>}
          </dl>
        </details>
      </div>
      <div className="fa-line fa-controls">
        <div role="group" aria-label="Group results" className="fc-tabbar cp-views">
          {['Rounds', 'People', 'Models'].map(name => (
            <button type="button" className="fc-tab" key={name} aria-pressed={view === name} onClick={() => setView(name)}>{name}</button>
          ))}
        </div>
        {round && (
          <label>Round
            <select value={roundId} onChange={event => setRoundId(event.target.value)}>
              {report.rounds.map(r => <option key={r.round_id} value={r.round_id}>{r.round_id} · {statusLabel[r.status]}</option>)}
            </select>
          </label>
        )}
      </div>
      {round && (
        <div className="fa-line">
          <h2>Target · <time dateTime={round.target_utc}>{round.target_utc.slice(0, 16).replace('T', ' ')} UTC</time></h2>
          <span>Deadline · <time dateTime={round.deadline_utc}>{round.deadline_utc.slice(0, 16).replace('T', ' ')} UTC</time></span>
          {round.reason && <strong className="fa-held">Held · {round.reason}</strong>}
        </div>
      )}
      <p>{view === 'Rounds' ? 'Entry names apply only to this round. People can choose to share an alias.'
        : view === 'People' ? 'Opt-in aliases include manually edited forecasts.'
          : 'Only unedited forecasts count. Identical outputs count once per round for accuracy. Points include all unedited entries.'}</p>
      {rows?.length ? (
        <div className="fa-results" key={round?.round_id ?? view}>
          {rows.map(row => <Result key={row.alias ?? row.person ?? row.method.sha256} row={row} />)}
        </div>
      ) : <p className="fa-empty">No {round ? 'entries' : view.toLowerCase()} in this report. Results unavailable.</p>}
      {round?.unallocated && (
        <div className="fa-line fa-remainder">
          <h3>Unallocated simulated points</h3>
          <Awards points={round.unallocated} />
        </div>
      )}
      <div className="fa-notes">
        <h2>Reading the results</h2>
        <p>Mean absolute error (MAE) and baseline MAE use the same airport and target pairs. Lower is better.
          Positive bias means too warm. Negative skill means higher error than the baseline. Skill is unavailable for a perfect baseline.</p>
        <p>Best, individual and contribution are separate ways to distribute 10,000 simulated points per scored round. Do not add them together.</p>
      </div>
    </>
  );
}

export default function ForecastAccuracyReport() {
  const input = useRef(null);
  const [report, setReport] = useState(null);
  const [state, setState] = useState('empty');

  async function open(file) {
    setReport(null);
    setState('reading');
    try {
      const value = file ? JSON.parse(await file.text()) : await loadExample();
      if (!validReport(value) || (!file && value.source !== 'synthetic')) throw new Error();
      setReport(value);
      setState('ready');
    } catch {
      setState('error');
    }
  }

  return (
    <div className="fa-view">
      <header className="fc-head">
        <div>
          <h1>Forecast accuracy</h1>
          <p className="fc-lede">Explore six-hour airport temperature forecasts from WRFComp. These results are separate from weekly station activity.</p>
        </div>
        <div className="fa-actions">
          <input hidden type="file" aria-label="Open report" ref={input} accept=".json,application/json" disabled={state === 'reading'}
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void open(file);
            }} />
          <button type="button" disabled={state === 'reading'} onClick={() => input.current.click()}><FileUp size={17} aria-hidden />Open report</button>
          {report
            ? <button type="button" onClick={() => { setReport(null); setState('empty'); }}>Close report</button>
            : <button type="button" disabled={state === 'reading'} onClick={() => open()}><FlaskConical size={17} aria-hidden />View synthetic example</button>}
        </div>
      </header>
      {report ? <Report report={report} /> : (
        <div className="fa-intro">
          <Thermometer size={32} aria-hidden />
          {state === 'error'
            ? <h2 role="alert">Could not open this report. Check the file and version.</h2>
            : <h2 role="status">{state === 'reading' ? 'Reading report…' : 'No report loaded'}</h2>}
          <p>Open a public WRFComp accuracy v1 JSON file to see matched errors and simulated points. The file stays in this tab. Leave private entries and receipts out.</p>
          <p>No live standings. No WRF is paid.</p>
        </div>
      )}
    </div>
  );
}
