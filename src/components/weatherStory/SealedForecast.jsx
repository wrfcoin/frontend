import { useEffect, useMemo, useState } from 'react';
import { useIsDarkTheme } from '../../theme/ThemeProvider';
import SceneSurface from './SceneSurface';
import { useScene } from './useScene';
import './fieldScene.css';

// Require a zoned timestamp. Date.parse alone normalizes impossible dates
// and interprets timestamps without an offset in the visitor's time zone.
function deadlineTime(value) {
  if (typeof value !== 'string') return null;
  const match =
    /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      value,
    );
  if (!match) return null;
  const date = new Date(match[1] + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== match[1]) return null;
  const ms = Date.parse(value);
  // Browsers truncate fractions beyond milliseconds. Never round a deadline down.
  const tail = /\.\d{3}(\d+)/.exec(value);
  return Number.isFinite(ms) ? ms + (tail && /[1-9]/.test(tail[1]) ? 1 : 0) : null;
}

function useDeadline(value) {
  const at = deadlineTime(value);
  const [, wake] = useState(0);
  const reached = at !== null && Date.now() >= at;
  useEffect(() => {
    if (at === null || reached) return undefined;
    let timer;
    const check = () => {
      window.clearTimeout(timer);
      const left = at - Date.now();
      if (left <= 0) wake((n) => n + 1);
      else timer = window.setTimeout(check, Math.min(left, 2147483647));
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [at, reached]);
  return { at, reached };
}

function Envelope({ theme, revealed, enabled }) {
  // No forecast, unit, reading or identifier is passed to the graphics code.
  const state = useMemo(() => ({ theme, revealed }), [theme, revealed]);
  const { canvas, status, playing, setPlaying } = useScene({ name: 'sealed', state, enabled });
  return (
    <div className="field-art sf-art" data-ready={status === 'ready' && enabled && playing} data-open={revealed}>
      <div className="sf-sun" />
      <div className="field-shadow" />
      <SceneSurface
        canvas={canvas}
        poster={revealed ? '/scenes/sealed/open-' : '/scenes/sealed/closed-'}
        theme={theme}
      />
      {enabled && status !== 'still' && (
        <button
          className="field-motion"
          type="button"
          onClick={() => setPlaying(!playing)}
          aria-label={playing ? 'Pause animation' : 'Play animation'}
        >
          {playing ? 'Ⅱ' : '▶'}
        </button>
      )}
    </div>
  );
}

/**
 * The caller must withhold non-public predictions. This deadline is an
 * additional display gate, never authority to release a private record.
 * @param {{forecast:number|null,unit:string,deadline:string|null,observation:number|null,loading?:boolean,error?:boolean,cancelled?:boolean}} props
 */
export default function SealedForecast({
  forecast,
  unit,
  deadline,
  observation,
  loading = false,
  error = false,
  cancelled = false,
}) {
  const theme = useIsDarkTheme() ? 'dark' : 'light';
  const { at, reached } = useDeadline(deadline);
  const available = !loading && !error && !cancelled && at !== null;
  const revealed = available && reached && Number.isFinite(forecast) && typeof unit === 'string' && !!unit.trim();
  const measured = revealed && Number.isFinite(observation);
  const difference = measured ? Math.abs(forecast - observation) : null;
  let message = 'Sealed until the deadline';
  if (cancelled) message = 'Forecast cancelled';
  else if (loading) message = 'Loading forecast…';
  else if (error || at === null) message = 'Forecast unavailable';
  else if (reached && !revealed) message = 'Waiting for the forecast to be released';
  else if (revealed && observation == null) message = 'Waiting for an observation';
  else if (revealed && !measured) message = 'Observation unavailable';
  else if (measured) message = 'Forecast and observation';
  return (
    <section className="field-scene sf" data-tone={theme} aria-label="Sealed forecast">
      <div className="field-copy">
        <h2>
          Sealed <em>forecast</em>
        </h2>
        <p role="status">{message}</p>
        {available && (
          <p className="field-note">
            Deadline{' '}
            <time dateTime={deadline}>
              {new Date(at)
                .toISOString()
                .replace('T', ' ')
                .replace(/(\.000)?Z$/, ' UTC')}
            </time>
          </p>
        )}
        {revealed && (
          <dl className="field-values">
            <div>
              <dt>Saved forecast</dt>
              <dd>
                {forecast} {unit}
              </dd>
            </div>
            <div>
              <dt>Observed</dt>
              <dd>{measured ? observation + ' ' + unit : '—'}</dd>
            </div>
            {Number.isFinite(difference) && (
              <div>
                <dt>Absolute difference</dt>
                <dd>
                  {Number(difference.toPrecision(12))} {unit}
                </dd>
              </div>
            )}
          </dl>
        )}
        <p className="field-note">
          The prediction is fixed in advance. Compare it with the reading for the same time and place.
        </p>
      </div>
      <Envelope theme={theme} revealed={revealed} enabled={available} />
    </section>
  );
}
