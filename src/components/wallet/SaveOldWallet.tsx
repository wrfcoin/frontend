import React, { useCallback, useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Typography from '@mui/material/Typography';
import { WrfAlert } from '../DesignSystem/WrfAlert';
import { WrfButton } from '../DesignSystem/WrfButton';
import { WrfInput } from '../DesignSystem/WrfInput';
import { WrfModal } from '../DesignSystem/WrfModal';
import {
  deleteSavedOldRecord, OldWalletSaveError, oldWalletState, saveAndOpenOldWallet,
  type OldWalletSaveCode, type OldWalletState, type OpenedWallet,
} from '../../services/oldWalletSave';
import { vaultSupported, VAULT_UNSUPPORTED_MESSAGE } from '../../services/walletVault';
import type { WalletLeftover } from '../../services/walletLeftovers';
import { WALLETS_CHANGED_EVENT } from './activeWallet';

export const NO_OFFER: Partial<Record<OldWalletState, string>> = {
  unproven: 'It can\'t be saved with a password here: this site can\'t confirm that the words open this address.',
  'holds-more': 'It can\'t be saved with a password here: the record may hold more than this one wallet, and that would be lost.',
  'other-wallet': 'It can\'t be saved with a password here: this browser already holds another saved wallet, and that one is never replaced.',
};
const FAILED: Record<OldWalletSaveCode, string> = {
  changed: 'Something changed in the meantime. The old record is still here. Close this and look again.',
  'other-wallet': 'Another wallet was saved in this browser in the meantime. It was not replaced, and the old record is still here.',
  unproven: 'The words do not open this address. Nothing was saved, and the old record is still here.',
  'holds-more': 'The record may hold more than this one wallet. Nothing was saved, and the old record is still here.',
  'wrong-password': 'Wrong password. Nothing was changed.',
  'not-saved': 'The browser did not save the wallet. Its storage may be full. The old record is still here.',
};
export const PASSWORD_RULE = 'Use a password of at least 8 characters and type it twice.';
export const DELETE_AGREE = 'I have my recovery words outside this browser, or I will keep this password safe. Without one of them, nobody can open this wallet.';
export const DELETE_FAILED = 'The old record was not deleted, because something changed in the meantime. Close this and look again.';

/** For an old record with readable words: save its wallet with a password, see it open, then delete the record. */
export default function SaveOldWallet({ item, onChanged }: { item: WalletLeftover; onChanged?: () => void }) {
  const [state, setState] = useState<OldWalletState | null>(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [opened, setOpened] = useState<OpenedWallet | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const live = useRef(true);

  const look = useCallback(() => {
    oldWalletState(item).then(next => { if (live.current) setState(next); }).catch(() => { /* nothing is offered */ });
  }, [item]);
  useEffect(() => {
    live.current = true;
    look();
    window.addEventListener(WALLETS_CHANGED_EVENT, look);
    window.addEventListener('storage', look);
    return () => { live.current = false; window.removeEventListener(WALLETS_CHANGED_EVENT, look); window.removeEventListener('storage', look); };
  }, [look]);

  const changed = () => { window.dispatchEvent(new Event(WALLETS_CHANGED_EVENT)); onChanged?.(); };
  const close = () => {
    if (busy) return;
    setOpen(false); setPassword(''); setAgain(''); setOpened(null); setAgreed(false); setError('');
  };
  const isNew = state === 'can-save';

  const save = async () => {
    if (busy) return;
    if (isNew && (password.length < 8 || password !== again)) { setError(PASSWORD_RULE); return; }
    setBusy(true); setError('');
    try {
      setOpened(await saveAndOpenOldWallet(item, password, isNew));
      setPassword(''); setAgain('');
    } catch (err) {
      setError(FAILED[err instanceof OldWalletSaveError ? err.code : 'not-saved']);
    } finally {
      setBusy(false);
      changed();
    }
  };
  const remove = async () => {
    if (busy || !opened || !agreed) return;
    setBusy(true); setError('');
    let gone = false;
    try { gone = await deleteSavedOldRecord(item, opened); } catch { /* said below */ }
    if (live.current) { setBusy(false); if (!gone) setError(DELETE_FAILED); }
    if (gone) changed();
  };

  if (state === null || state === 'no-words') return null;
  if (NO_OFFER[state]) return <Typography variant="body2" sx={{ mt: 0.5 }}>{NO_OFFER[state]}</Typography>;
  if (!vaultSupported()) return <Typography variant="body2" sx={{ mt: 0.5 }}>{VAULT_UNSUPPORTED_MESSAGE}</Typography>;
  const field = (label: string, value: string, set: (next: string) => void, id: string) => (
    <WrfInput
      label={label}
      type="password"
      value={value}
      disabled={busy}
      onChange={(e: React.ChangeEvent<HTMLInputElement>) => set(e.target.value)}
      autoComplete={isNew ? 'new-password' : 'current-password'}
      inputProps={{ 'data-testid': id }}
    />
  );
  return (
    <>
      {!isNew && <Typography variant="body2" sx={{ mt: 0.5 }}>The same wallet is also saved with a password.</Typography>}
      <WrfButton variant="primary" size="sm" sx={{ mt: 1, mr: 1 }} onClick={() => setOpen(true)} data-testid={`old-wallet-save-${item.name}`}>
        {isNew ? 'Save it with a password' : 'Check the password'}
      </WrfButton>
      <WrfModal
        open={open}
        onClose={close}
        maxWidth="sm"
        fullWidth
        title={opened ? 'Your wallet opens with your password' : isNew ? 'Save this wallet with a password' : 'Check that the saved wallet opens'}
        actions={opened ? (
          <>
            <WrfButton variant="ghost" onClick={close} disabled={busy}>Keep the old record</WrfButton>
            <WrfButton variant="primary" onClick={() => void remove()} disabled={busy || !agreed} data-testid="old-wallet-delete">Delete the old record</WrfButton>
          </>
        ) : (
          <>
            <WrfButton variant="ghost" onClick={close} disabled={busy}>Cancel</WrfButton>
            <WrfButton variant="primary" onClick={() => void save()} loading={busy} disabled={busy || !password} data-testid="old-wallet-confirm">{isNew ? 'Save' : 'Check'}</WrfButton>
          </>
        )}
      >
        <Typography sx={{ fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontSize: '0.8125rem', wordBreak: 'break-all', mb: 1.5 }}>{item.address}</Typography>
        {opened ? (
          <>
            <Typography>It is saved here with your password. The old record is still here too, and its words can be read without a password. Delete the old record now?</Typography>
            <FormControlLabel
              sx={{ mt: 1.5, alignItems: 'flex-start' }}
              control={<Checkbox checked={agreed} disabled={busy} onChange={e => setAgreed(e.target.checked)} sx={{ pt: 0 }} inputProps={{ 'data-testid': 'old-wallet-agree' } as React.InputHTMLAttributes<HTMLInputElement>} />}
              label={DELETE_AGREE}
            />
          </>
        ) : (
          <Box sx={{ display: 'grid', gap: 1.5 }}>
            <Typography>
              {isNew
                ? 'The wallet and its address stay the same. The password only locks this browser\'s copy. WRFCoin can\'t reset it.'
                : 'Enter the password of the saved wallet. If it opens, you can delete the old record.'}
            </Typography>
            {field(isNew ? 'New password' : 'Password', password, setPassword, 'old-wallet-password')}
            {isNew && field('Type it again', again, setAgain, 'old-wallet-again')}
          </Box>
        )}
        {error && <WrfAlert severity="error" sx={{ mt: 1.5 }}>{error}</WrfAlert>}
      </WrfModal>
    </>
  );
}
