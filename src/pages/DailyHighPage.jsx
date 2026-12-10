import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { WrfAlert, WrfCard } from '../components/DesignSystem';
import {
  LEADERBOARD_WINDOWS, readBucketLeaderboard, readBucketQuestions, readBucketStatus, readMyBucketForecasts, saveBucketForecast,
} from '../services/bucketForecastApi';
import { useForecasterThemeVars } from './publicForecastersShared';
import { useSignedInWallet } from './friendChallengesShared';
import { fmtTimeLeft } from './forecastDailyStreak';
import {
  STEP, bucketLabel, bucketStreak, defaultSpread, evenSpread, fmtChance, fmtPoints, nudge, peakIndex, readyToSave, sumProbs,
} from './dailyHigh';
import './PublicForecastersPage.css';
import './DailyHighPage.css';

/**
 * Daily high (epic 14): "how warm will it get at this station?" as a chance for each 1-degree bucket. Settled by
 * the station's own chain readings and scored so that honest chances do best on average. Points only.
 * Behind VITE_ENABLE_BUCKET_FORECASTS (route) and the backend's BUCKET_FORECASTS_ENABLED (every read 404s while off).
 */
/** Questions are read again at least this often while the page is open. */
export const QUESTIONS_REFRESH_MS = 30 * 60_000;
export const POINTS_NOTE = 'Points only: nothing is paid. Other people\'s chances are never shown.';

const SAVE_ERRORS = {
  QUESTION_CLOSED: 'This question has closed. Tomorrow\'s opens once today\'s high is in.',
  WALLET_SCHEME_NOT_ALLOWED: 'This kind of wallet cannot play daily high yet.',
  WALLET_SCHEME_UNKNOWN: 'Sign in again with your wallet to play.',
  TOO_MANY_FORECASTS: 'Too many changes in a short time. Wait a few minutes.',
  VALIDATION_ERROR: 'Give a chance for every bucket, adding up to 100 %.',
};

function saveError(result) {
  if (result.kind === 'signed_out') return 'Your wallet session ended. Sign in again on the Wallet page.';
  if (result.kind === 'rate_limited') return 'Too many requests. Try again in a minute.';
  if (result.kind === 'refused') return SAVE_ERRORS[result.code] ?? result.message ?? 'The server did not take this forecast.';
  return 'Saving failed. Try again in a minute.';
}

function useNow(fixed) {
  const [now, setNow] = useState(() => fixed ?? Date.now());
  useEffect(() => {
    if (fixed !== undefined) return undefined;
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [fixed]);
  return fixed ?? now;
}

const dayLabel = iso => {
  const ms = Date.parse(`${iso}T12:00:00Z`);
  return Number.isFinite(ms) ? new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : iso;
};
const keyOf = q => `${q.stationAlias}|${q.day}`;

function StationCard({ q, mine, unit, selected, onSelect, now }) {
  const open = q.status === 'open' && Date.parse(q.closesAt) > now;
  const peak = mine ? peakIndex(mine.probs) : -1;
  let line;
  if (q.status === 'settled' && q.result && !q.result.void) line = <>High <strong>{unit === 'C' ? `${q.result.highC} °C` : `${q.result.highF} °F`}</strong></>;
  else if (q.status === 'void') line = 'No result: too few readings that day';
  else if (open) line = <>Open · closes in {fmtTimeLeft(Date.parse(q.closesAt) - now)}</>;
  else line = 'Closed · result after the day ends';
  return (
    <button type="button" className={`dh-tile${selected ? ' dh-tile--on' : ''}`} onClick={onSelect} aria-pressed={selected} data-testid={`dh-tile-${q.stationAlias}`}>
      <span className="dh-tile-station">{q.stationAlias}</span>
      <span className="dh-tile-day">High on {dayLabel(q.day)}</span>
      <span className="dh-tile-line">{line}</span>
      <span className="dh-tile-foot">
        <span>{q.entries} {q.entries === 1 ? 'forecast' : 'forecasts'}</span>
        {mine && peak >= 0 ? <span className="dh-tile-mine">You: {fmtChance(mine.probs[peak])} on {bucketLabel(q.buckets[peak], unit)}</span> : null}
      </span>
    </button>
  );
}

function Spreader({ q, mine, unit, you, now, onSaved }) {
  const open = q.status === 'open' && Date.parse(q.closesAt) > now;
  const [probs, setProbs] = useState(() => (mine ? mine.probs.slice() : defaultSpread(q.buckets.length)));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  useEffect(() => { setProbs(mine ? mine.probs.slice() : defaultSpread(q.buckets.length)); setNotice(null); }, [q, mine]);
  const total = sumProbs(probs);
  const editable = open && Boolean(you);
  const outcome = q.result && !q.result.void ? q.result.bucket : null;
  const max = Math.max(1, ...probs);

  const save = async () => {
    setBusy(true);
    setNotice(null);
    const result = await saveBucketForecast({ stationAlias: q.stationAlias, day: q.day, probs });
    setBusy(false);
    if (result.kind === 'ok') { setNotice({ tone: 'success', text: 'Saved. You can change it until the question closes.' }); onSaved(); }
    else setNotice({ tone: 'warning', text: saveError(result) });
  };

  return (
    <div className="dh-spread" data-testid="dh-spread">
      <p className="dh-q">How warm will it get at <strong>{q.stationAlias}</strong> on {dayLabel(q.day)}?</p>
      <p className="dh-sub">
        {open ? <>Spread 100 % over the buckets. Closes in {fmtTimeLeft(Date.parse(q.closesAt) - now)}, at the start of the station&apos;s day.</>
          : outcome !== null ? <>The station&apos;s high was {unit === 'C' ? `${q.result.highC} °C` : `${q.result.highF} °F`}.</>
            : q.status === 'void' ? 'No result: the station had too few hours of readings that day, so nobody gets points.'
              : 'Closed. The result comes from the station\'s readings after the day ends.'}
      </p>
      <ol className="dh-buckets" aria-label="Buckets">
        {q.buckets.map((b, i) => (
          <li key={b.index} className={`dh-bucket${i === outcome ? ' dh-bucket--hit' : ''}`} data-testid={`dh-bucket-${i}`}>
            <span className="dh-bucket-label">{bucketLabel(b, unit)}{i === outcome ? <span className="dh-hit"> · the high</span> : null}</span>
            <span className="dh-bar" aria-hidden="true"><span style={{ width: `${Math.round((probs[i] / max) * 100)}%` }} /></span>
            <span className="dh-pct">{fmtChance(probs[i] ?? 0)}</span>
            {editable ? (
              <span className="dh-step">
                <button type="button" onClick={() => setProbs(p => nudge(p, i, -STEP))} disabled={probs[i] <= 0} aria-label={`Less on ${bucketLabel(b, unit)}`}>−</button>
                <button type="button" onClick={() => setProbs(p => nudge(p, i, STEP))} aria-label={`More on ${bucketLabel(b, unit)}`}>+</button>
              </span>
            ) : null}
          </li>
        ))}
      </ol>
      {editable ? (
        <div className="dh-actions">
          <span className={`dh-total${total === 10_000 ? ' dh-total--ok' : ''}`} data-testid="dh-total" role="status">
            Total {fmtChance(total)}{total < 10_000 ? ` · add ${fmtChance(10_000 - total)}` : total > 10_000 ? ` · remove ${fmtChance(total - 10_000)}` : ''}
          </span>
          <button type="button" className="dh-ghost" onClick={() => setProbs(evenSpread(q.buckets.length))}>Spread evenly</button>
          <button type="button" className="dh-ghost" onClick={() => setProbs(mine ? mine.probs.slice() : defaultSpread(q.buckets.length))}>Reset</button>
          <button type="button" className="dh-save" onClick={save} disabled={busy || !readyToSave(probs)}>{mine ? 'Save changes' : 'Save forecast'}</button>
        </div>
      ) : open && !you ? (
        <p className="dh-signin"><Link to="/wallet">Sign in with your wallet</Link> to make a forecast. Your wallet is your account: no email or name is asked for.</p>
      ) : mine && q.result && !q.result.void && mine.result && !mine.result.void ? (
        <p className="dh-score" data-testid="dh-score">You gave the high&apos;s bucket {fmtChance(mine.result.chanceOnOutcome)}: <strong>{fmtPoints(mine.result.points)}</strong>.</p>
      ) : null}
      {notice ? <WrfAlert severity={notice.tone} role="status" className="dh-notice">{notice.text}</WrfAlert> : null}
      <p className="dh-how">Scored with the ranked probability score: chance near the real high counts, and honest chances do best on average. Up to 1,000,000 points per question.</p>
    </div>
  );
}

function Leaderboard({ you }) {
  const [days, setDays] = useState(7);
  const [board, setBoard] = useState({ state: 'loading' });
  useEffect(() => {
    let live = true;
    setBoard({ state: 'loading' });
    readBucketLeaderboard(days).then(r => { if (live) setBoard(r.kind === 'ok' ? { state: 'ok', data: r.data } : { state: 'unavailable' }); });
    return () => { live = false; };
  }, [days]);
  return (
    <WrfCard component="section" aria-label="Leaderboard" className="fc-section" noPadding
      header={<div className="fc-section-head"><h2>Leaderboard</h2>
        <div className="fc-tabbar" role="tablist" aria-label="Leaderboard window">
          {LEADERBOARD_WINDOWS.map(w => <button key={w} type="button" role="tab" aria-selected={days === w} className={`fc-tab${days === w ? ' fc-tab--active' : ''}`} onClick={() => setDays(w)}>{w} days</button>)}
        </div></div>}>
      {board.state === 'loading' ? <p className="fc-loading">Loading…</p> : null}
      {board.state === 'unavailable' ? <p className="fc-loading">The leaderboard is unavailable right now.</p> : null}
      {board.state === 'ok' && board.data.leaders.length === 0 ? <p className="fc-loading" data-testid="dh-board-empty">No one has {board.data.minForecasts} settled forecasts in the last {board.data.window} days yet.</p> : null}
      {board.state === 'ok' && board.data.leaders.length > 0 ? (
        <>
          <table className="fc-table" data-testid="dh-board">
            <thead><tr><th>#</th><th>Forecaster</th><th className="fc-num">Forecasts</th><th className="fc-num">Average</th></tr></thead>
            <tbody>
              {board.data.leaders.map(l => (
                <tr key={`${l.rank}-${l.profileKey}`}>
                  <td className={`fc-rank${l.rank <= 3 ? ' fc-rank--top' : ''}`}>{l.rank}</td>
                  <td><span className="fc-addr">{l.profileKey ? <Link to={`/forecasters/${l.profileKey}`}>{l.profileKey.slice(0, 10)}…</Link> : <span className="fc-mono">—</span>}</span></td>
                  <td className="fc-num">{l.forecasts}</td>
                  <td className="fc-num">{fmtPoints(l.meanPoints)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="fc-foot"><span>Ranked by the exact average score; at least {board.data.minForecasts} settled forecasts.{you ? '' : ' Sign in to take part.'}</span></div>
        </>
      ) : null}
    </WrfCard>
  );
}

function MyResults({ rows, unit, now }) {
  const s = bucketStreak(rows, now);
  const recent = rows.filter(r => r.status !== 'open').slice(0, 6);
  return (
    <WrfCard component="section" aria-label="Your results" className="fc-section" noPadding header={<div className="fc-section-head"><h2>Your results</h2></div>}>
      <dl className="dh-stats" data-testid="dh-stats">
        <div><dt>Streak</dt><dd>{s.current} {s.current === 1 ? 'day' : 'days'}</dd></div>
        <div><dt>Best</dt><dd>{s.best} {s.best === 1 ? 'day' : 'days'}</dd></div>
        <div><dt>Settled</dt><dd>{s.settled}</dd></div>
        <div><dt>Average</dt><dd>{s.average === null ? '—' : fmtPoints(s.average)}</dd></div>
      </dl>
      {recent.length > 0 ? (
        <ul className="dh-recent">
          {recent.map(r => (
            <li key={`${r.stationAlias}|${r.day}`}>
              <span className="dh-recent-what">{r.stationAlias} · {dayLabel(r.day)}</span>
              <span className="dh-recent-res">
                {r.result && !r.result.void ? <>{unit === 'C' ? `${r.result.highC} °C` : `${r.result.highF} °F`} · {fmtChance(r.result.chanceOnOutcome)} on it · <strong>{fmtPoints(r.result.points)}</strong></>
                  : r.status === 'void' ? 'no result (too few readings)' : 'waiting for the day to end'}
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="fc-loading">Your settled forecasts show here.</p>}
      <p className="dh-note">A streak is consecutive days with a forecast. Streaks and points are for fun; nothing is paid.</p>
    </WrfCard>
  );
}

export default function DailyHighPage({ now: fixedNow }) {
  const themeVars = useForecasterThemeVars();
  const you = useSignedInWallet();
  const now = useNow(fixedNow);
  const [status, setStatus] = useState({ state: 'loading' });
  const [questions, setQuestions] = useState({ rows: [], loadedAt: 0 });
  // The wallet's own forecasts are private: kept with the wallet they belong to and shown only to that wallet.
  const [mineState, setMineState] = useState({ wallet: null, rows: [] });
  const walletRef = useRef(you);
  walletRef.current = you;
  const mine = useMemo(() => (you && mineState.wallet === you ? mineState.rows : []), [you, mineState]);
  const [tab, setTab] = useState('tomorrow');
  const [unit, setUnit] = useState(null);
  const [picked, setPicked] = useState(null);

  const loadMine = useCallback(async () => {
    const wallet = you;
    if (!wallet) { setMineState({ wallet: null, rows: [] }); return; }
    const r = await readMyBucketForecasts();
    // Fence: an answer for a wallet that is no longer signed in (a switch while it was on its way) is dropped.
    if (walletRef.current !== wallet) return;
    setMineState({ wallet, rows: r.kind === 'ok' ? r.data.forecasts : [] });
  }, [you]);

  useEffect(() => {
    let live = true;
    (async () => {
      const s = await readBucketStatus();
      if (!live) return;
      if (s.kind === 'not_found') return setStatus({ state: 'off' });
      if (s.kind !== 'ok') return setStatus({ state: 'unavailable' });
      const q = await readBucketQuestions();
      if (!live) return;
      setQuestions({ rows: q.kind === 'ok' ? q.data.questions : [], loadedAt: now });
      setStatus({ state: 'ok', data: s.data });
    })();
    return () => { live = false; };
    // Status is read once; questions reload below when a shown question's close time passes.
  }, []);

  // Today and Tomorrow are each station's own local days: once a shown question's close time passes (its day
  // has started), the assignments are stale, so read the questions again. The backend opens the next day's
  // question a little after a station's day starts, so the list is also read again every QUESTIONS_REFRESH_MS.
  const nextBoundary = useMemo(() => {
    const ahead = questions.rows.map(q => Date.parse(q.closesAt)).filter(t => Number.isFinite(t) && t > questions.loadedAt);
    return ahead.length > 0 ? Math.min(...ahead) : null;
  }, [questions]);
  useEffect(() => {
    if (status.state !== 'ok') return undefined;
    const due = (nextBoundary !== null && now >= nextBoundary) || now - questions.loadedAt >= QUESTIONS_REFRESH_MS;
    if (!due) return undefined;
    let live = true;
    readBucketQuestions().then(q => { if (live && q.kind === 'ok') setQuestions({ rows: q.data.questions, loadedAt: now }); });
    return () => { live = false; };
  }, [now, nextBoundary, status.state, questions.loadedAt]);
  useEffect(() => { loadMine(); }, [loadMine]);

  const shown = useMemo(() => questions.rows.filter(q => q.tab === tab), [questions, tab]);
  const mineBy = useMemo(() => new Map(mine.map(m => [`${m.stationAlias}|${m.day}`, m])), [mine]);
  const selected = shown.find(q => keyOf(q) === picked) ?? shown[0] ?? null;
  const u = unit ?? (status.state === 'ok' ? status.data.displayUnit : 'F');

  return (
    <div className="public-read-page fc-page dh-page" data-testid="daily-high" style={themeVars}>
      <header className="fc-head">
        <div>
          <h1>Daily high</h1>
          <p className="fc-lede">How warm will it get at a weather station tomorrow? Spread 100 % over 1-degree buckets. The station&apos;s own readings settle it, and the score rewards honest chances.</p>
          <p className="fc-note">{POINTS_NOTE}</p>
        </div>
      </header>

      {status.state === 'loading' ? <p className="fc-loading">Loading…</p> : null}
      {status.state === 'off' ? (
        <WrfCard component="section" className="fc-section"><p data-testid="dh-off">Daily high forecasts are not open yet. Try <Link to="/forecast/new">Make a forecast</Link> meanwhile.</p></WrfCard>
      ) : null}
      {status.state === 'unavailable' ? <WrfAlert severity="warning" role="status">Daily high is unavailable right now. Try again in a minute.</WrfAlert> : null}

      {status.state === 'ok' ? (
        <>
          <div className="dh-toolbar">
            <div className="fc-tabbar" role="tablist" aria-label="Day">
              {[['today', 'Today'], ['tomorrow', 'Tomorrow']].map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} className={`fc-tab${tab === k ? ' fc-tab--active' : ''}`} onClick={() => { setTab(k); setPicked(null); }}>{label}</button>
              ))}
            </div>
            <div className="fc-tabbar" role="tablist" aria-label="Unit">
              {['F', 'C'].map(k => <button key={k} type="button" role="tab" aria-selected={u === k} className={`fc-tab${u === k ? ' fc-tab--active' : ''}`} onClick={() => setUnit(k)}>°{k}</button>)}
            </div>
          </div>

          {shown.length === 0 ? (
            <WrfCard component="section" className="fc-section"><p data-testid="dh-none">{tab === 'tomorrow' ? 'Tomorrow\'s questions open once each station\'s high for today is in.' : 'No questions for today.'}</p></WrfCard>
          ) : (
            <div className="dh-tiles" role="list" aria-label="Stations">
              {shown.map(q => (
                <div role="listitem" key={keyOf(q)}>
                  <StationCard q={q} mine={mineBy.get(keyOf(q))} unit={u} now={now} selected={selected && keyOf(selected) === keyOf(q)} onSelect={() => setPicked(keyOf(q))} />
                </div>
              ))}
            </div>
          )}

          <div className="dh-grid">
            {selected ? (
              <WrfCard component="section" aria-label="Your forecast" className="fc-section" noPadding header={<div className="fc-section-head"><h2>{tab === 'tomorrow' ? 'Your forecast' : 'Today'}</h2></div>}>
                <Spreader key={`${you ?? ''}|${keyOf(selected)}`} q={selected} mine={mineBy.get(keyOf(selected)) ?? null} unit={u} you={you} now={now} onSaved={loadMine} />
              </WrfCard>
            ) : <div />}
            <div>
              {you ? <MyResults rows={mine} unit={u} now={now} /> : null}
              <Leaderboard you={you} />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
