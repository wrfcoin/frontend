import React, { useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import { WrfAlert } from '../DesignSystem/WrfAlert';
import { WrfButton } from '../DesignSystem/WrfButton';
import { WrfCard } from '../DesignSystem/WrfCard';
import { WrfInput } from '../DesignSystem/WrfInput';
import { WrfModal } from '../DesignSystem/WrfModal';
import { palette } from '../DesignSystem/tokens';
import { stationBound } from '../../services/stationBoundWallets';
import { readVault } from '../../services/walletVault';
import { findWalletLeftovers, leftoverConfirmText, removeWalletLeftover, walletLeftovers, type WalletLeftover } from '../../services/walletLeftovers';
import { holdsReadableWords } from '../../services/oldWalletSave';
import { WALLETS_CHANGED_EVENT } from './activeWallet';
import SaveOldWallet from './SaveOldWallet';

const mono = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

export const LEFTOVERS_TITLE = 'Also saved in this browser';
export const LEFTOVER_STATION_BOUND = 'This wallet owns a weather station, so its record cannot be deleted from this browser.';
export const LEFTOVER_CHANGED = 'It changed in the meantime, so nothing was deleted. Close this and look again.';
export const LEFTOVER_FAILED = 'It could not be deleted. It is still in this browser.';

export function leftoverTitle(item: WalletLeftover): string {
  if (item.kind === 'old') return 'A wallet record from an earlier version of this site';
  if (item.kind === 'copy') return `A kept copy of a saved wallet that could not be read${item.keptOn ? ` (${item.keptOn})` : ''}`;
  return 'A saved wallet that can\'t be read';
}

/** What it may hold, in plain words. Never the content itself. */
export const leftoverNote = (item: WalletLeftover): string => (holdsReadableWords(item)
  ? 'Its recovery words are saved here without a password. Anyone who uses this browser can take this wallet.'
  : item.kind === 'old'
    ? 'It may hold recovery words that anyone who uses this browser can read.'
    : 'It may still hold the wallet\'s recovery words, encrypted with your password.');

export interface LeftoverChoice { on: boolean; typed: string }
export const NOT_CHOSEN: LeftoverChoice = { on: false, typed: '' };
export const leftoverConfirmed = (item: WalletLeftover, choice: LeftoverChoice = NOT_CHOSEN): boolean =>
  choice.on && choice.typed.trim().toLowerCase() === leftoverConfirmText(item);

/** A wallet that owns a station stays (owner ruling 2026-10-28), unless the same wallet is also saved the usual way. */
function heldByStation(item: WalletLeftover): boolean {
  return Boolean(item.address && item.address !== readVault()?.address.toLowerCase() && stationBound(item.address).bound);
}

export function LeftoverName({ item }: { item: WalletLeftover }) {
  return (
    <>
      <Typography sx={{ fontWeight: 600 }}>{leftoverTitle(item)}</Typography>
      <Typography sx={{ fontFamily: item.address ? mono : undefined, fontSize: '0.8125rem', wordBreak: 'break-all', color: palette.text.secondary }}>
        {item.address ?? 'Its address can\'t be read.'}
      </Typography>
      <Typography variant="body2" sx={{ mt: 0.5 }}>{leftoverNote(item)}</Typography>
    </>
  );
}

/** One record with its own tick and its own typed confirmation. */
export function LeftoverDelete({ item, choice = NOT_CHOSEN, onChange, disabled = false }: {
  item: WalletLeftover; choice?: LeftoverChoice; onChange: (next: LeftoverChoice) => void; disabled?: boolean;
}) {
  if (heldByStation(item)) return <WrfAlert severity="warning" sx={{ mt: 1 }}>{LEFTOVER_STATION_BOUND}</WrfAlert>;
  const text = leftoverConfirmText(item);
  return (
    <Box sx={{ mt: 1 }}>
      <FormControlLabel
        control={<Checkbox checked={choice.on} disabled={disabled} onChange={e => onChange({ on: e.target.checked, typed: '' })} inputProps={{ 'data-testid': `leftover-tick-${item.name}` } as React.InputHTMLAttributes<HTMLInputElement>} />}
        label="Delete it. I have its recovery words, or I don't need this wallet any more."
      />
      {choice.on && (
        <>
          <Typography variant="body2" sx={{ my: 1 }}>
            {item.address ? 'To confirm, type the last 4 characters of its address: ' : 'To confirm, type the word '}
            <strong style={{ fontFamily: mono }}>{text}</strong>
          </Typography>
          <WrfInput
            label={item.address ? 'Last 4 characters of its address' : 'Type the word'}
            value={choice.typed}
            disabled={disabled}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange({ on: true, typed: e.target.value })}
            autoComplete="off"
            inputProps={{ 'data-testid': `leftover-typed-${item.name}`, maxLength: 8, style: { fontFamily: mono } }}
          />
        </>
      )}
    </Box>
  );
}

/** `version` goes up when a record's text changes: it starts its part of the page afresh without using the secret text as a key. */
interface Listed { item: WalletLeftover; version: number }
const list = (before: Listed[], items: WalletLeftover[]): Listed[] => items.map(item => {
  const old = before.find(entry => entry.item.name === item.name);
  return { item, version: old ? old.version + (old.item.raw === item.raw ? 0 : 1) : 0 };
});

/** The wallet page's list of what else is here, each with its own way to delete it. Nothing when there is nothing. */
export default function WalletLeftovers({ onChanged }: { onChanged?: () => void }) {
  const [items, setItems] = useState(() => list([], walletLeftovers()));
  const [open, setOpen] = useState<WalletLeftover | null>(null);
  const [choice, setChoice] = useState(NOT_CHOSEN);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const look = () => setItems(before => list(before, walletLeftovers()));
    const found = findWalletLeftovers();
    setItems(before => list(before, found));
    window.addEventListener(WALLETS_CHANGED_EVENT, look);
    window.addEventListener('storage', look);
    return () => { window.removeEventListener(WALLETS_CHANGED_EVENT, look); window.removeEventListener('storage', look); };
  }, []);
  const close = useCallback(() => { setOpen(null); setChoice(NOT_CHOSEN); setError(''); }, []);
  const remove = async () => {
    if (!open || busy || !leftoverConfirmed(open, choice) || heldByStation(open)) return;
    setBusy(true); setError('');
    try {
      if (!(await removeWalletLeftover(open))) { setError(LEFTOVER_CHANGED); return; }
      close();
      window.dispatchEvent(new Event(WALLETS_CHANGED_EVENT));
      onChanged?.();
    } catch {
      setError(LEFTOVER_FAILED);
    } finally { setBusy(false); }
  };
  if (items.length === 0) return null;
  return (
    <WrfCard component="section" aria-labelledby="wallet-leftovers" sx={{ mt: 2 }} data-testid="wallet-leftovers">
      <Typography id="wallet-leftovers" component="h2" sx={{ fontWeight: 600, fontSize: '1rem', m: 0 }}>{LEFTOVERS_TITLE}</Typography>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {items.map(({ item, version }) => (
          <Box component="li" key={item.name} sx={{ py: 1.5, borderBottom: `1px solid ${palette.background.tertiary}`, '&:last-child': { borderBottom: 0, pb: 0 } }}>
            <LeftoverName item={item} />
            <Typography variant="body2" sx={{ mt: 0.5 }}>It stays in this browser until you delete it.</Typography>
            <SaveOldWallet key={version} item={item} onChanged={onChanged} />
            <WrfButton variant="ghost" size="sm" onClick={() => setOpen(item)} aria-label={`Delete: ${leftoverTitle(item)}`} data-testid={`leftover-open-${item.name}`}>Delete…</WrfButton>
          </Box>
        ))}
      </Box>
      <WrfModal
        open={open !== null}
        onClose={close}
        maxWidth="sm"
        fullWidth
        title="Delete this from this browser?"
        actions={(
          <>
            <WrfButton variant="ghost" onClick={close} disabled={busy}>Keep it</WrfButton>
            <WrfButton variant="primary" onClick={() => void remove()} disabled={busy || !open || heldByStation(open) || !leftoverConfirmed(open, choice)} data-testid="leftover-confirm">Delete</WrfButton>
          </>
        )}
      >
        {open && (
          <>
            <LeftoverName item={open} />
            <Typography sx={{ mt: 1.5 }}>If you have no recovery words for this wallet, this may be its last trace. Deleting it cannot be undone.</Typography>
            <LeftoverDelete item={open} choice={choice} onChange={setChoice} disabled={busy} />
          </>
        )}
        {error && <WrfAlert severity="error" sx={{ mt: 1.5 }}>{error}</WrfAlert>}
      </WrfModal>
    </WrfCard>
  );
}
