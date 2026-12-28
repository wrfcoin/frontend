import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { WrfAlert, WrfButton, WrfCard } from '../components/DesignSystem';
import { curlLine, firstInput, MAX_LINES, sendTry, tryBudget, tryPath, TRY_LIMIT, TRY_READS, type TryRead, type TryResult } from '../services/tryApi';
import { useForecasterThemeVars } from './publicForecastersShared';
import './PublicForecastersPage.css';
import './TryApiPage.css';

/** The words for every answer that is not data. */
export function tryMessage(result: Exclude<TryResult, { kind: 'ok' }>, read: TryRead): string {
  switch (result.kind) {
  case 'empty': return 'The site answered, but the answer is empty.';
  case 'off':
    if (read.id === 'supply') return 'Supply figures are not published on this site.';
    return read.input?.kind === 'block' ? 'There is no block with this number yet, or this read is not switched on here.' : 'This site does not offer this read.';
  case 'none_yet': return 'There is no competition for this week yet.';
  case 'busy': return 'The site is busy with reads from your internet address. Wait for the countdown, then try again.';
  case 'not_sent': return 'Nothing was sent. Wait for the countdown, then try again.';
  case 'offline': return 'No answer came back. Check your connection and try again.';
  default: return `The site could not answer this read (error ${result.status}). Try again later.`;
  }
}

const size = (bytes: number) => (bytes < 1024 ? `${bytes} bytes` : `${(bytes / 1024).toFixed(1)} KB`);

function CopyLine({ line, title }: { line: string; title: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => setState('idle'), [line]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(line); setState('copied'); } catch { setState('failed'); }
  };
  return (
    <div className="ta-curl">
      <code>{line}</code>
      <button type="button" className="fc-copy" onClick={() => void copy()} aria-label={`Copy the command for ${title}`}>
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Select and copy' : 'Copy'}
      </button>
    </div>
  );
}

function ReadCard({ read, blocked, onSent }: { read: TryRead; blocked: boolean; onSent: () => void }) {
  const [input, setInput] = useState(() => firstInput(read));
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<TryResult | null>(null);
  const gone = useRef<globalThis.AbortController | null>(null);
  useEffect(() => () => gone.current?.abort(), []);
  const path = tryPath(read.id, input);
  const isBlock = read.input?.kind === 'block';
  const wrongInput = isBlock && input !== '' && path === null;

  const send = async () => {
    if (sending || path === null) return;
    const stop = new globalThis.AbortController();
    gone.current = stop;
    setSending(true); setResult(null);
    const pending = sendTry(read.id, input, stop.signal);
    onSent();
    const answer = await pending;
    if (stop.signal.aborted) return;
    setSending(false); setResult(answer); onSent();
  };
  const change = (value: string) => { setInput(value); setResult(null); };

  return (
    <li>
      <WrfCard className="ta-card" data-testid={`try-${read.id}`}>
        <form onSubmit={event => { event.preventDefault(); void send(); }}>
          <h2>{read.title}</h2>
          <p className="ta-what">{read.what}</p>
          <p className="ta-path"><span className="ta-get">GET</span> <code>/api{path ?? read.path.replace('{}', '…')}</code></p>
          <div className="ta-row">
            {read.input?.kind === 'choice' && (
              <label className="ta-field">{read.input.label}
                <select value={input} disabled={sending} onChange={event => change(event.target.value)}>
                  {read.input.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            )}
            {read.input?.kind === 'block' && (
              <label className="ta-field">{read.input.label}
                <input
                  inputMode="numeric" autoComplete="off" maxLength={12} placeholder="for example 1000" value={input} disabled={sending}
                  aria-invalid={wrongInput} onChange={event => change(event.target.value.trim())}
                />
              </label>
            )}
            <WrfButton type="submit" variant="primary" size="sm" disabled={sending || blocked || path === null} aria-label={`Try it: ${read.title}`}>
              {sending ? 'Asking…' : 'Try it'}
            </WrfButton>
          </div>
          {wrongInput && <p className="ta-hint" role="alert">Use digits only, for example 1000.</p>}
        </form>
        {path !== null && <CopyLine line={curlLine(path)} title={read.title} />}
        <div aria-live="polite">
          {result?.kind === 'ok' && (
            <div className="ta-answer">
              <p className="ta-meta">Answer: {size(result.bytes)} in {(result.ms / 1000).toFixed(1)} s{result.cut ? `. Shortened here: ${result.lines > MAX_LINES ? `the first ${MAX_LINES} of ${result.lines.toLocaleString('en-US')} lines` : 'the first part'}` : ''}</p>
              {/* Focusable, so a keyboard can scroll it. */}
              <pre tabIndex={0} aria-label={`Answer for ${read.title}`}>{result.text}</pre>
            </div>
          )}
          {result && result.kind !== 'ok' && <WrfAlert severity={result.kind === 'offline' || result.kind === 'error' ? 'error' : 'info'}>{tryMessage(result, read)}</WrfAlert>}
        </div>
      </WrfCard>
    </li>
  );
}

/**
 * Try the API in your browser (VITE_ENABLE_API_TRY). Twelve public reads from a fixed list. Nothing is sent before a
 * click, nothing repeats by itself, and no login is ever sent.
 */
export default function TryApiPage() {
  const themeVars = useForecasterThemeVars();
  const [budget, setBudget] = useState(() => tryBudget());
  const refresh = useCallback(() => setBudget(tryBudget()), []);
  // Only the countdown and the number left; this never sends anything.
  useEffect(() => {
    const timer = setInterval(refresh, 1000);
    window.addEventListener('storage', refresh);
    return () => { clearInterval(timer); window.removeEventListener('storage', refresh); };
  }, [refresh]);
  const waiting = budget.waitSeconds > 0;

  return (
    <div className="public-read-page fc-page ta-page" data-testid="try-api" style={themeVars as React.CSSProperties}>
      <header className="fc-head">
        <div>
          <h1>Try the API in your browser</h1>
          <p className="fc-lede">Ask this site for its public data and see the real answer. You need no wallet and no key. These requests only read, and never send your login.</p>
        </div>
      </header>
      <div className="ta-budget" data-testid="try-budget">
        <strong>{waiting
          ? `${budget.paused ? 'The site asked for a pause.' : `You used all ${TRY_LIMIT} tries.`} Next try in ${budget.waitSeconds} s`
          : `${budget.left} of ${TRY_LIMIT} tries left this minute`}</strong>
        <p>These reads count against the same limit as normal browsing: 30 a minute for your internet address. So this page stops at {TRY_LIMIT}.</p>
      </div>
      <ul className="ta-list">
        {TRY_READS.map(read => <ReadCard key={read.id} read={read} blocked={waiting} onSent={refresh} />)}
      </ul>
      <p className="fc-note">Using the data in your own program? Read the <Link className="fc-guide" to="/policies#api-terms">API terms</Link> first. More for developers is on the <Link className="fc-guide" to="/downloads">downloads page</Link>.</p>
    </div>
  );
}
