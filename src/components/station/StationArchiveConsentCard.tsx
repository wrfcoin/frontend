import React, { useState } from 'react';
import { Box, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import { useStationArchiveConsent } from '../../hooks/api/useStationArchiveConsent';
import {
  CONSENT_SETTLE_SECONDS,
  fateOf,
  ownerWalletIsHere,
  readForSigning,
  sendArchiveConsent,
  signArchiveConsent,
  type ArchiveConsentView,
  type ConsentAnswer,
  type SentAnswer,
} from '../../services/walletCrypto/stationArchiveConsent';
import ApiError from '../../utils/apiError';

/**
 * "Permanent public archive": the notice, and the owner's yes or no. Shown only to the station's owner, and only where
 * the backend has it on. Two equal buttons, nothing pre-selected. The full notice stays on screen until the answer is
 * signed, because the signature covers that exact text.
 */

const text = 'var(--wrf-ds-text-primary, #F8FAFC)';
const textSecondary = 'var(--wrf-ds-text-secondary, #94A3B8)';
const border = 'var(--wrf-ds-border, #334155)';
const card = 'var(--wrf-ds-bg-secondary, #1E293B)';

const dayOf = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString([], { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const dateOf = (seconds: number) => new Date(seconds * 1000).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

// styles/theme.css turns the text of every hovered button white, which cannot be read on the light card.
const button = {
  flex: '1 1 220px', minHeight: 48, textTransform: 'none', fontWeight: 700, color: text, borderColor: textSecondary, '&:hover': { color: text, borderColor: text },
} as const;

export const NEEDS_NEW_ID = 'This station needs a new ID before it can join the archive.';
export const NO_WALLET = 'To answer, open this page in the browser where the station owner\'s recovery-phrase wallet is saved. A passkey wallet cannot answer.';
const YES_AGAIN = 'Nothing new is being archived. Say yes again if you want to continue.';

export function statusLine(view: ArchiveConsentView): string {
  if (view.answer === null) return 'Your answer: none yet. Nothing is archived.';
  const given = `Your answer: ${view.answer}, given ${dateOf(view.answeredAt ?? 0)}.`;
  if (view.answer === 'no') return `${given} No new days are archived.`;
  if (view.stoppedByHand) return `${given} We have stopped archiving this station since then. ${YES_AGAIN}`;
  if (view.stationChanged) return `${given} The station's ownership or settings changed on the chain after that, so this yes has ended. ${YES_AGAIN}`;
  if (view.firstArchivedDay === null) return `${given} The notice has changed since then. ${YES_AGAIN}`;
  if (!view.archiving) return `${given} No new days are archived. ${view.cannotJoinBecause ?? 'The station is not active or cannot be checked right now.'}`;
  return `${given} Archiving starts with ${dayOf(view.firstArchivedDay)} (UTC).`;
}

const quoted = (answer: ConsentAnswer) => `"${answer}"`;

/** One honest line about an answer that was just sent. Null when the normal status line says it all. */
export function sentLine(sent: SentAnswer, fate: ReturnType<typeof fateOf>): string | null {
  switch (fate) {
  case 'in-force': return null;
  case 'stored': return `We have stored your ${quoted(sent.answer)}.${sent.readAgain ? ' This page could not be loaded again to show it.' : ''}`;
  case 'overtaken': return `Your ${quoted(sent.answer)} was not stored, because another answer arrived first.`;
  case 'lost': return `Your ${quoted(sent.answer)} did not arrive and can no longer be stored. Nothing was changed.`;
  case 'may-arrive': {
    const until = new Date((sent.expiresAt + CONSENT_SETTLE_SECONDS) * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return `Your ${quoted(sent.answer)} has not arrived so far. It can still arrive until ${until}.`;
  }
  default: return sent.readAgain
    ? `Your answer: unknown. We could not find out whether your ${quoted(sent.answer)} arrived.`
    : `Your answer: unknown. Checking whether your ${quoted(sent.answer)} arrived…`;
  }
}

/** Only for a failure before anything was sent, or a refusal by the server: in both cases nothing was stored. */
function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    return error.status >= 400 && error.status < 500 && error.message
      ? error.message : 'The archive cannot be reached right now. Nothing was signed or sent. Please try again later.';
  }
  return error instanceof Error && error.message ? error.message : 'Something went wrong. Nothing was changed.';
}

function Answer({ view, stationId, onSent }: { view: ArchiveConsentView; stationId: string; onSent: (sent: SentAnswer) => void }) {
  const [choice, setChoice] = useState<ConsentAnswer | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const running = view.answer === 'yes' && !view.stoppedByHand && !view.stationChanged && view.firstArchivedDay !== null;
  const stopping = view.answer === 'yes' && choice === 'no';
  const offerYes = view.canSayYes && !running;
  const offerNo = view.answer !== 'no';

  const send = async () => {
    if (!choice || !password || busy) return;
    setBusy(true);
    setError(null);
    const typed = password;
    setPassword('');
    try {
      const current = await readForSigning(stationId, view);
      const signed = await signArchiveConsent(current, choice, typed);
      const outcome = await sendArchiveConsent(stationId, signed);
      setChoice(null);
      onSent({ answer: signed.answer, counter: signed.counter, expiresAt: signed.expiresAt, stored: outcome === 'stored', readAgain: false });
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {stopping && (
        <Box data-testid="archive-stop-warning" sx={{ borderLeft: '3px solid #F59E0B', pl: 2, mb: 2.5, '& p + p': { mt: 1.5 } }}>
          <Typography sx={{ color: text, fontWeight: 700 }}>Stop archiving new days?</Typography>
          <Typography sx={{ color: text }}>
            No more days from this station will be archived after we receive your answer. If a day is being archived at that
            moment, it may still be added.
          </Typography>
          <Typography sx={{ color: text }}>Days already in the archive stay there. Nobody can take them back.</Typography>
        </Box>
      )}
      <Box data-testid="archive-notice" sx={{ borderLeft: '3px solid #3B82F6', pl: 2, mb: 2.5, '& p + p': { mt: 1.5 } }}>
        {view.notice.paragraphs.map((paragraph) => <Typography key={paragraph} sx={{ color: text }}>{paragraph}</Typography>)}
      </Box>
      {!ownerWalletIsHere(view) ? (
        <Typography sx={{ color: text }}>{NO_WALLET}</Typography>
      ) : choice === null ? (
        <>
          <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1.5}>
            {offerYes && <Button variant="outlined" sx={button} onClick={() => setChoice('yes')}>Yes, archive my readings</Button>}
            {offerNo && (
              <Button variant="outlined" sx={button} onClick={() => setChoice('no')}>
                {view.answer === 'yes' ? 'Stop archiving new days' : 'No, don\'t archive them'}
              </Button>
            )}
          </Stack>
          {!view.canSayYes && !running && (
            <Typography sx={{ color: text, mt: 1.5 }} data-testid="archive-cannot-join">
              {view.cannotJoinBecause ?? 'This station cannot join the archive right now.'}
            </Typography>
          )}
          <Typography variant="body2" sx={{ color: textSecondary, mt: 1.5 }}>
            {view.answer === 'yes'
              ? 'Stopping keeps out new days. Days already archived stay public.'
              : 'Your answer is signed on this device with the wallet that owns this station. It moves no coins and sends no name or email.'}
          </Typography>
        </>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <Typography sx={{ color: text, mb: 1.5 }} data-testid="archive-choice">
            {choice === 'yes' ? 'You chose: yes, archive my readings.' : stopping ? 'You chose: stop archiving new days.' : 'You chose: no, don\'t archive them.'}
          </Typography>
          <TextField
            label="Wallet password" type="password" autoComplete="current-password" size="small" fullWidth disabled={busy}
            value={password} onChange={(event) => setPassword(event.target.value)} sx={{ maxWidth: 420, mb: 1.5 }}
          />
          <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1.5}>
            <Button type="submit" variant="outlined" sx={button} disabled={busy || !password}>
              {busy ? 'Signing…' : stopping ? 'Sign and stop' : `Sign my ${choice}`}
            </Button>
            <Button variant="outlined" sx={button} disabled={busy} onClick={() => { setChoice(null); setPassword(''); setError(null); }}>
              {stopping ? 'Keep archiving' : 'Back'}
            </Button>
          </Stack>
        </form>
      )}
      {error && <Typography role="alert" sx={{ color: text, mt: 1.5 }}>{error}</Typography>}
    </>
  );
}

function ConsentCard({ stationId, isOwner }: { stationId: string; isOwner: boolean }) {
  const { state, reload } = useStationArchiveConsent(stationId, isOwner);
  const [sent, setSent] = useState<SentAnswer | null>(null);
  const [checking, setChecking] = useState(false);
  // An answer whose fate is open keeps the card on screen, whatever the next read says.
  if (!isOwner || (state === null && sent === null)) return null;

  const readAgain = async (about: SentAnswer) => {
    setChecking(true);
    await reload();
    setSent({ ...about, readAgain: true });
    setChecking(false);
  };
  const known = state === 'unavailable' ? null : state;
  const fate = sent && fateOf(sent, known);
  const line = sent && fate && sentLine(sent, fate);
  // Without a read after the sending, what is on screen may be out of date: no status and no buttons from it.
  const outdated = fate === 'unknown' || fate === 'stored';
  const view = !outdated && known && !known.needsNewId ? known : null;
  return (
    <Card data-testid="station-archive-consent" sx={{ bgcolor: card, border: `1px solid ${border}`, borderRadius: 3, color: text, my: 3 }}>
      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h6" component="h2" sx={{ color: text, fontWeight: 700 }}>Permanent public archive</Typography>
        {(view || line) && (
          <Box role="status" sx={{ mt: 0.5, mb: 2, '& p + p': { mt: 1 } }}>
            {line && <Typography sx={{ color: text }}>{line}</Typography>}
            {view && <Typography sx={{ color: textSecondary }}>{statusLine(view)}</Typography>}
          </Box>
        )}
        {sent && (outdated || fate === 'may-arrive') && (
          <Button variant="outlined" sx={{ ...button, mb: view ? 2.5 : 0 }} disabled={checking} onClick={() => { void readAgain(sent); }}>
            {checking ? 'Checking…' : 'Check again'}
          </Button>
        )}
        {view ? (
          <Answer
            key={view.sign.counter} view={view} stationId={stationId}
            onSent={(answer) => { setSent(answer); void readAgain(answer); }}
          />
        ) : !line && (
          <Typography sx={{ color: text, mt: 1 }}>
            {known?.needsNewId ? NEEDS_NEW_ID : 'Your archive answer cannot be shown right now. Please try again later.'}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

/** Its own instance per station, so that what was sent for one is never shown for another. */
export default function StationArchiveConsentCard(props: { stationId: string; isOwner: boolean }) {
  return <ConsentCard key={props.stationId} {...props} />;
}
