import { useEffect, useRef, useState } from 'react';
import { CalendarDays, FileUp, FlaskConical } from 'lucide-react';
import { validCatalog } from '../data/forecastCatalog/catalog';
import { example, localReport } from '../data/forecastCatalog/assets';
import './ForecastAccuracyReport.css';

const status = { accepting: 'Accepting at snapshot', closed: 'Closed', held: 'Held' };

function Utc({ value }) {
  return <time dateTime={value}>{value.slice(0, -1).replace('T', ' ')} UTC</time>;
}

function Publication({ source, round }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (typeof URL.createObjectURL !== 'function' || typeof URL.revokeObjectURL !== 'function') return undefined;
    const file = localReport(source, round);
    if (!file) return undefined;
    const href = URL.createObjectURL(file);
    setUrl(href);
    return () => URL.revokeObjectURL(href);
  }, [source, round]);

  if (!round.report) return <p>Withheld</p>;
  return url
    ? <a className="fc-guide" href={url} download="round-report.json">Download synthetic report</a>
    : <p>Available in catalog · unavailable locally</p>;
}

function Listing({ source, round }) {
  const report = round.report;
  return (
    <article className="fa-result" aria-label={round.round_id}>
      <div className="fa-line">
        <h3>{round.round_id}</h3>
        <span className={`cp-pill fa-${round.status}`}>{status[round.status]}</span>
      </div>
      <p>{round.airport_count} {round.airport_count === 1 ? 'airport' : 'airports'}</p>
      <dl className="fa-attribution">
        <div><dt>Deadline</dt><dd><Utc value={round.deadline_utc} /></dd></div>
        <div><dt>Target</dt><dd><Utc value={round.target_utc} /></dd></div>
      </dl>
      <h4 className="fa-count">Round report</h4>
      <Publication source={source} round={round} />
      <details>
        <summary>Evidence · SHA-256</summary>
        <dl>
          <dt>Rules</dt><dd><code>{round.round_sha256}</code></dd>
          {report && <>
            <dt>Report · {report.bytes.toLocaleString('en-US')} bytes</dt><dd><code>{report.sha256}</code></dd>
            <dt>Seal</dt><dd><code>{report.seal_sha256}</code></dd>
            <dt>Observations</dt><dd><code>{report.truth_sha256}</code></dd>
          </>}
        </dl>
      </details>
    </article>
  );
}

export default function ForecastCatalog() {
  const input = useRef(null);
  const [catalog, setCatalog] = useState(null);
  const [state, setState] = useState('empty');
  async function load(file) {
    setCatalog(null);
    setState('reading');
    try {
      const data = file ? JSON.parse(await file.text()) : example;
      if (!validCatalog(data) || (!file && data.source !== 'synthetic')) throw new Error();
      setCatalog(data);
      setState('ready');
    } catch {
      setState('error');
    }
  }

  return (
    <div className="fa-view cp-catalog">
      <header className="fc-head">
        <div>
          <h1>Round catalog</h1>
          <p className="fc-lede">Browse WRFComp airport temperature rounds. Participation is invitation-only. There is no public submission.</p>
        </div>
        <div className="fa-actions">
          <input hidden ref={input} type="file" accept=".json,application/json" aria-label="Catalog JSON" disabled={state === 'reading'}
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void load(file);
            }} />
          <button type="button" disabled={state === 'reading'} onClick={() => input.current.click()}><FileUp size={17} aria-hidden />Open catalog</button>
          {catalog
            ? <button type="button" onClick={() => { setCatalog(null); setState('empty'); }}>Close catalog</button>
            : <button type="button" disabled={state === 'reading'} onClick={() => load()}><FlaskConical size={17} aria-hidden />View synthetic example</button>}
        </div>
      </header>
      {catalog ? <>
        <div className="fa-source">
          <div className="fa-line">
            <strong role="status">{catalog.source === 'synthetic' ? 'Synthetic catalog' : 'Pilot catalog'}</strong>
            <span>Snapshot · <Utc value={catalog.as_of_utc} /></span>
          </div>
          <p>{catalog.source === 'synthetic' ? 'All rounds are fictional.' : 'Local file with an unverified source.'} Status applies only at the snapshot time. Only invited entrants can submit before the deadline.</p>
        </div>
        <div className="fa-results">
          {catalog.rounds.map(round => <Listing key={round.round_id} source={catalog.source} round={round} />)}
        </div>
        {!catalog.rounds.length && <p>No rounds listed.</p>}
        <p className="fa-notes">No WRF is paid. Verifying a published report requires independent witness hashes and pilot replay.</p>
      </> : (
        <div className="fa-intro">
          <CalendarDays size={32} aria-hidden />
          {state === 'error' ? <h2 role="alert">Could not open this catalog. Choose a public WRFComp catalog v1 file.</h2>
            : <h2 role="status">{state === 'reading' ? 'Reading catalog…' : 'No catalog loaded'}</h2>}
          <p>Open a public WRFComp catalog v1 JSON file to see deadlines, targets and report availability. The file stays in this tab.</p>
          <p>Keep invitations, entries and receipts private.</p>
        </div>
      )}
    </div>
  );
}
