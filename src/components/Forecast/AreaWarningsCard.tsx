import React, { useEffect, useState } from 'react';
import { WrfAlert, WrfButton, WrfCard, WrfInput } from '../DesignSystem';
import { NTFY_TOPIC_RE, createPushSubscription, currentPushSubscription, webPushSupported } from '../../services/payoutNotifications';
import {
  forgetArea, getAreaWarnings, rememberArea, rememberedAreas, subscribeArea, unsubscribeArea,
  type AreaResult, type AreaWarnings, type Channel, type Hazard, type Remembered,
} from '../../services/areaWarnings';

/**
 * Official National Weather Service warnings for the square the visitor just looked up, and a sign-up for new
 * ones. Hidden while the server has the feature off. "No warning" is only shown with the time of a check that
 * worked; a failed check says so.
 */
const KINDS: Array<[Hazard, string]> = [['rain', 'Heavy rain and flood'], ['heat', 'Heat'], ['wind', 'Wind and storms']];
const kindNames = (h: Hazard[]) => KINDS.filter(([k]) => h.includes(k)).map(([, name]) => name.toLowerCase()).join(', ');
const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

function problem(code: string | null, status: number | null): string {
  if (code === 'PERMISSION_DENIED') return 'Notifications are blocked for this site in your browser settings.';
  if (code === 'TOO_MANY_AREAS') return 'You already have three areas. Turn one off first.';
  if (code === 'CHANNEL_REJECTED') return 'The first message was not accepted, so nothing was switched on. Please try again.';
  if (code === 'SUBSCRIPTIONS_FULL') return 'No new areas can be added right now.';
  if (status === 429 || code === 'WARNINGS_BUSY') return 'Too many requests. Try again in a minute.';
  return 'That did not work. Nothing was changed; please try again.';
}
const suggestTopic = () => `wrfcoin-warn-${Array.from(globalThis.crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('')}`;

export default function AreaWarningsCard({ square }: { square: string }) {
  const [result, setResult] = useState<AreaResult<AreaWarnings> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [areas, setAreas] = useState<Remembered[]>(rememberedAreas);
  const [browserOn, setBrowserOn] = useState<boolean | null>(null);
  const [kinds, setKinds] = useState<Hazard[]>(['rain', 'heat', 'wind']);
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const controller = new globalThis.AbortController();
    setResult(null);
    setMessage(null);
    getAreaWarnings(square, controller.signal).then(setResult).catch(() => { /* aborted: a newer square is loading */ });
    return () => controller.abort();
  }, [square, attempt]);
  useEffect(() => { currentPushSubscription().then(s => setBrowserOn(s !== null)).catch(() => setBrowserOn(null)); }, [areas]);

  // 404: this network's edge does not offer the feature.
  if (!result || (!result.ok && (result.code === 'AREA_WARNINGS_DISABLED' || result.status === 404))) return null;

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    try { setMessage({ ok: true, text: await action() }); }
    catch (e) { const err = e as { code?: string | null; status?: number | null }; setMessage({ ok: false, text: problem(err?.code ?? null, err?.status ?? null) }); }
    finally { setAreas(rememberedAreas()); setBusy(false); }
  };
  const turnOn = (getChannel: () => Promise<Channel>) => run(async () => {
    const channel = await getChannel();
    const r = await subscribeArea(square, kinds, channel);
    if (!r.ok) throw r;
    rememberArea({ square, hazards: kinds, channel: channel.channel, ...(channel.channel === 'ntfy' ? { topic: channel.topic } : {}) });
    if (r.value.confirmed === false) return 'Saved, but the first message could not be sent. If you do not see one, turn it off and try again.';
    return r.value.confirmed === null ? 'Changed.' : 'On. A first message should arrive in a few seconds.';
  });
  const turnOff = (a: Remembered) => run(async () => {
    const endpoint = a.channel === 'webpush' ? (await currentPushSubscription())?.endpoint : undefined;
    // No push subscription left in this browser: the server drops it at the next send, so just forget it here.
    if (a.channel === 'ntfy' || endpoint) {
      const r = await unsubscribeArea(a.square, a.channel === 'ntfy' ? { channel: 'ntfy', topic: a.topic as string } : { channel: 'webpush', endpoint: endpoint as string });
      if (!r.ok) throw r;
    }
    forgetArea(a);
    return `Turned off for ${a.square}.`;
  });

  const data = result.ok ? result.value : null;
  const push = data?.notify.webPushPublicKey && webPushSupported() ? data.notify.webPushPublicKey : null;
  const ntfy = Boolean(data?.notify.ntfyServer);
  const lost = browserOn === false && areas.some(a => a.channel === 'webpush');

  return (
    <WrfCard component="section" aria-label="Official warnings" data-testid="area-warnings" className="pf-section"
      header={<><h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>Official warnings</h2><span className="pf-section-sub">Rain, heat and wind · National Weather Service</span></>}>
      <div className="pf-warn">
        {!data && (
          <WrfAlert severity="warning" role="alert">
            Warnings could not be checked just now. This does not mean there are none: see <a href="https://www.weather.gov/" target="_blank" rel="noopener noreferrer">weather.gov</a>.{' '}
            <WrfButton variant="outline" size="sm" onClick={() => setAttempt(n => n + 1)}>Check again</WrfButton>
          </WrfAlert>
        )}
        {data && !data.covered && <p className="pf-small">The U.S. National Weather Service does not cover this area. Please use your own country&apos;s weather service for warnings.</p>}
        {data?.covered && (
          <>
            {data.warnings.map(w => (
              <WrfAlert key={`${w.event}|${w.endsAt}|${w.headline}`} severity="warning">
                <strong>{w.event}</strong> until {when(w.endsAt)}. {w.headline}{w.office ? ` (${w.office})` : ''}
              </WrfAlert>
            ))}
            <p className="pf-small">
              {data.warnings.length === 0 && 'No official rain, heat or wind warning was in force here when we checked. '}
              Checked {when(data.checkedAt)} for the middle of this 11 km square, so a small storm at its edge can be missed. Cold, snow and coastal warnings are not included here.{' '}
              <a href={data.officialUrl} target="_blank" rel="noopener noreferrer">See the official page</a>.
            </p>
          </>
        )}

        {data?.covered && (push || ntfy) && (
          <div className="pf-warn-signup">
            <h3>Tell me about new warnings here</h3>
            <div className="pf-warn-line" role="group" aria-label="Kinds of warning">
              {KINDS.map(([k, name]) => (
                <label key={k}><input type="checkbox" checked={kinds.includes(k)} disabled={busy} onChange={e => setKinds(list => KINDS.map(([x]) => x).filter(x => (x === k ? e.target.checked : list.includes(x))))} /> {name}</label>
              ))}
            </div>
            {push && (
              <div><WrfButton variant="primary" size="sm" disabled={busy || kinds.length === 0} onClick={() => turnOn(async () => ({ channel: 'webpush', subscription: await createPushSubscription(push) }))}>Turn on in this browser</WrfButton></div>
            )}
            {ntfy && (
              <div>
                <p className="pf-small">{push ? 'Or on your phone' : 'On your phone'}, with the free <a href="https://ntfy.sh/" target="_blank" rel="noopener noreferrer">ntfy app</a>: choose the server {data.notify.ntfyServer}, subscribe to a topic and add it here. Anyone who knows the topic can read it, and the area with it, so keep the random one.</p>
                <div className="pf-warn-line pf-warn-topic">
                  <WrfInput label="ntfy topic" value={topic} onChange={e => setTopic(e.target.value.trim())} autoComplete="off" spellCheck={false} error={topic !== '' && !NTFY_TOPIC_RE.test(topic)} errorMessage="12 to 64 letters, digits, - or _." />
                  <WrfButton variant="outline" size="sm" disabled={busy} onClick={() => setTopic(suggestTopic())}>Random topic</WrfButton>
                  <WrfButton variant="primary" size="sm" disabled={busy || kinds.length === 0 || !NTFY_TOPIC_RE.test(topic)} onClick={() => turnOn(async () => ({ channel: 'ntfy', topic }))}>Add topic</WrfButton>
                </div>
              </div>
            )}
            <p className="pf-small">
              Checked about every {data.notify.checkEveryMinutes} minutes. Messages can arrive late or not at all: never rely on this alone for your safety.
              We keep this 11 km square, the kinds you chose, and {ntfy ? <>this browser&apos;s push address or your topic</> : <>this browser&apos;s push address</>}. No name, email or wallet.
            </p>
          </div>
        )}

        {areas.length > 0 && (
          <div className="pf-warn-signup">
            <h3>On from this browser</h3>
            {lost && <WrfAlert severity="warning">This browser no longer accepts our notifications, so its warnings have stopped. Turn them on again.</WrfAlert>}
            <ul>{areas.map(a => (
              <li key={`${a.square}|${a.channel}|${a.topic ?? ''}`}>
                <span>{a.square} · {kindNames(a.hazards)} · {a.channel === 'ntfy' ? `ntfy topic ${a.topic}` : 'this browser'}</span>
                <WrfButton variant="outline" size="sm" disabled={busy} aria-label={`Turn off ${a.square}`} onClick={() => turnOff(a)}>Turn off</WrfButton>
              </li>
            ))}</ul>
          </div>
        )}
        {message && <WrfAlert severity={message.ok ? 'success' : 'error'} role="status">{message.text}</WrfAlert>}
      </div>
    </WrfCard>
  );
}
