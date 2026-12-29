import RecoveryLength, { type PhraseStrength } from './RecoveryLength';
import React, { useState } from 'react';
import { Mnemonic } from 'ethers';
import { walletManager } from '../../utils/walletUtils';
import { readUnreadableVault, readVault, replaceUnreadableVault, saveVault, unlockVault, vaultSupported, VAULT_UNSUPPORTED_MESSAGE, isPasswordSaltedLegacyRecord, LEGACY_PASSWORD_WALLET_NOTICE } from '../../services/walletVault';
import {
  TAB_UNREADABLE_MESSAGE,
  TabPreserveError,
  getSecureWallet,
  hasUnreadableTabWallet,
  returnOldWalletRecord,
  setSecureWallet,
} from '../../services/secureWalletStorage';
import { holdsReadableWords } from '../../services/oldWalletSave';
import { walletLeftovers } from '../../services/walletLeftovers';
import { clearWalletAuthSession } from '../../services/walletAuthService';
import { FEATURES } from '../../config/features';
import { PASSKEY_WALLET_PATH } from '../../config/setupPaths';
import { IS_MAINNET } from '../../config/network';
import { useWallet } from '../../contexts/WalletContext.jsx';

const normalize = (words: string) => words.trim().toLowerCase().replace(/\s+/g, ' ');
const normalizeSpacing = (words: string) => words.trim().replace(/\s+/g, ' ');

export const DAMAGED_TITLE = 'A saved wallet is here but can\'t be read';
/** The one plain sentence a person agrees to before anything takes the place of a damaged record. */
export const DAMAGED_AGREE = 'I understand: this wallet takes the place of the one that can\'t be read. The damaged record is kept as a copy in this browser.';
export const MAYBE_DAMAGED = 'If you are sure the password is right, the saved copy may be damaged. Then recover this wallet from your words.';
export const STORAGE_FULL = 'This browser\'s storage is full, so the wallet could not be opened in this tab. Open the site in a new tab and try again.';

export const READABLE_OLD_NOTICE = 'An old wallet is saved in this browser without a password. See it on the Wallet page, under "Also saved in this browser".';

type Mode = 'damaged' | 'no-words' | 'select' | 'create' | 'import' | 'unlock';
const firstMode = (): Mode => (readVault() ? 'unlock' : readUnreadableVault() ? 'damaged' : 'select');

/** The launch web flow: no persistence or connection before backup verification. */
export default function WebWalletSetup({ onComplete }: { onComplete: (address: string) => void }) {
  const { connectWallet, disconnectWallet } = useWallet();
  const [legacyNotice] = useState(() => vaultSupported() && isPasswordSaltedLegacyRecord(getSecureWallet()) ? LEGACY_PASSWORD_WALLET_NOTICE : null);
  const [readableOld] = useState(() => vaultSupported() && walletLeftovers().some(holdsReadableWords));
  const [tabUnreadable, setTabUnreadable] = useState(() => hasUnreadableTabWallet());
  const [mode, setMode] = useState<Mode>(firstMode);
  // The damaged record the visitor was shown and decides about; a save is refused if it changed since.
  const [damaged, setDamaged] = useState(readUnreadableVault);
  const [agreed, setAgreed] = useState(false);
  // The words are right, but they belong to another wallet than the damaged record names: asked again with both.
  const [otherAddress, setOtherAddress] = useState<string | null>(null);
  const [strength, setStrength] = useState<PhraseStrength>(256);
  const [phrase, setPhrase] = useState('');
  const [pending, setPending] = useState('');
  const [verification, setVerification] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const resetSecrets = () => {
    setStrength(256); setPhrase(''); setPending(''); setVerification(''); setVerifying(false); setAcknowledged(false);
    setPassword(''); setConfirmation(''); setAgreed(false); setOtherAddress(null);
  };
  const startOver = () => { resetSecrets(); setDamaged(readUnreadableVault()); setMode(firstMode()); };
  const cancel = () => {
    startOver(); setError('');
  };
  const requireVaultSupport = () => {
    if (vaultSupported()) return true;
    resetSecrets(); setError(VAULT_UNSUPPORTED_MESSAGE); return false;
  };

  const prepare = async () => {
    if (!requireVaultSupport()) return;
    setError('');
    if (password.length < 8 || password !== confirmation) {
      setError('Use a password of at least 8 characters and confirm it.'); return;
    }
    setBusy(true);
    try {
      const words = normalize(mode === 'create' ? await walletManager.generateNewMnemonic(strength) : phrase);
      if (!Mnemonic.isValidMnemonic(words)) throw new Error('Enter a valid BIP-39 recovery phrase, including its checksum.');
      setPending(words); setPhrase(''); setVerification(''); setVerifying(false); setAcknowledged(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot prepare this wallet.');
    } finally { setBusy(false); }
  };

  const activate = async (words: string, expectedAddress?: string, otherConfirmed = false) => {
    if (!requireVaultSupport()) return;
    let connecting = false;
    setBusy(true); setError('');
    try {
      if (!Mnemonic.isValidMnemonic(normalize(words))) throw new Error('The saved recovery phrase is invalid.');
      // Preserve any old tab record BEFORE writing a vault or connecting.
      // Nothing in the tab is cleared at this point, so reuse an identical stored copy.
      returnOldWalletRecord({ keepInTab: true });
      const info = expectedAddress
        ? await walletManager.recoverWalletForAddress(words, expectedAddress)
        : await walletManager.createWalletFromMnemonic(normalize(words));
      if (expectedAddress && expectedAddress.toLowerCase() !== info.address.toLowerCase()) {
        throw new Error('The saved address does not match these recovery words.');
      }
      if (!expectedAddress && damaged) {
        // A new wallet always has another address, and its sentence says so; restored words are asked about once more.
        if (mode === 'import' && !otherConfirmed && damaged.address && damaged.address !== info.address.toLowerCase()) {
          setOtherAddress(info.address.toLowerCase()); return;
        }
        await replaceUnreadableVault(words, info.address, password, { seen: damaged, otherAddressConfirmed: otherConfirmed || mode === 'create' });
      } else if (!expectedAddress) await saveVault(words, info.address, password);
      clearWalletAuthSession();
      connecting = true;
      const result = await connectWallet('custom', { walletData: info });
      if (!result || result.receiveOnly || result.address?.toLowerCase() !== info.address.toLowerCase()) {
        throw new Error('The wallet connection did not verify this address.');
      }
      // Only public metadata survives login. The provider releases its login
      // signer; each Send unlocks the password-encrypted vault afresh.
      setSecureWallet({ address: info.address, publicKey: info.publicKey });
      resetSecrets();
      onComplete(info.address);
    } catch (err) {
      if (connecting) await disconnectWallet().catch(() => {});
      walletManager.lockWallet();
      if (err instanceof TabPreserveError && err.code === 'unreadable') {
        resetSecrets();
        setTabUnreadable(true);
        setError(err.message);
        return;
      }
      startOver();
      setError(
        err instanceof TabPreserveError
          ? err.message
          : (err as { name?: string })?.name === 'QuotaExceededError'
            ? STORAGE_FULL
            : err instanceof Error
              ? err.message
              : 'Cannot connect this wallet.',
      );
    } finally { setBusy(false); }
  };

  const confirmBackup = async () => {
    // Keep the boundary in the handler as well as the disabled button.
    if (!pending || !verifying || !acknowledged || normalize(verification) !== pending || (damaged && !agreed)) {
      setError('Write down your recovery words, then enter them again to verify your backup.'); return;
    }
    await activate(pending);
  };
  const unlock = async () => {
    if (!requireVaultSupport()) return;
    setBusy(true); setError('');
    try {
      const saved = await unlockVault(password);
      await activate(normalizeSpacing(saved.mnemonic), saved.address);
    } catch {
      resetSecrets(); setError(vaultSupported() ? `Unable to unlock this wallet. Check your password. ${MAYBE_DAMAGED}` : VAULT_UNSUPPORTED_MESSAGE);
    } finally { setBusy(false); }
  };

  if (tabUnreadable) return <section aria-label="Web wallet setup">
    <h2>Your WRFCoin wallet</h2>
    <p role="alert">{TAB_UNREADABLE_MESSAGE}</p>
  </section>;

  if (!vaultSupported()) return <section aria-label="Web wallet setup">
    <h2>Your WRFCoin wallet</h2>
    <p role="alert">{VAULT_UNSUPPORTED_MESSAGE}</p>
    {legacyNotice && <p role="note">{legacyNotice}</p>}
  </section>;

  return <section aria-label="Web wallet setup">
    <h2>Your WRFCoin wallet</h2>
    <p>Your recovery words restore your wallet. Keep an offline backup; anyone with them can use your wallet.</p>
    <p>The password only encrypts this browser’s copy. It is not part of your recovery phrase.</p>
    {legacyNotice && <p role="note">{legacyNotice}</p>}
    {readableOld && <p role="note">{READABLE_OLD_NOTICE} <a href="/wallet">Go to the Wallet page</a></p>}
    {error && <p role="alert">{error}</p>}
    {mode === 'damaged' && <>
      <h3>{DAMAGED_TITLE}</h3>
      <p>The copy in this browser is damaged. Nothing has been deleted. Your recovery words bring the wallet back.</p>
      {damaged?.address && <p>Its address seems to be <code>{damaged.address}</code></p>}
      <button type="button" onClick={() => { setError(''); setMode('import'); }}>Bring it back with my recovery words</button>
      <button type="button" onClick={() => { setError(''); setMode('no-words'); }}>I don’t have the words</button>
    </>}
    {mode === 'no-words' && <>
      <h3>Without the words, this wallet can’t be opened again</h3>
      <p>WRFCoin does not have your words and cannot recover them. You can start a new wallet. The damaged record is not deleted: it is kept as a copy in this browser.</p>
      <button type="button" onClick={() => { setError(''); setMode('create'); }}>Start a new wallet</button>
      {FEATURES.passkeyWallet && !IS_MAINNET && <p>Or <a href={PASSKEY_WALLET_PATH}>use a passkey wallet</a>. It has no words, and leaves the damaged record where it is.</p>}
      <button type="button" onClick={cancel}>Back</button>
    </>}
    {mode === 'select' && <>
      <button type="button" onClick={() => { setError(''); setMode('create'); }}>Create New Wallet</button>
      <button type="button" onClick={() => { setError(''); setMode('import'); }}>Import Recovery Phrase</button>
    </>}
    {mode === 'unlock' && <>
      <p>A wallet is encrypted in this browser. Unlock it to connect.</p>
      <label>Browser password<input type="password" autoComplete="current-password" value={password} disabled={busy} onChange={e => setPassword(e.target.value)} /></label>
      <button type="button" disabled={busy || !password} onClick={unlock}>Unlock Wallet</button>
      <button type="button" disabled={busy} onClick={() => { resetSecrets(); setError(''); setMode('import'); }}>Recover this wallet from words</button>
    </>}
    {(mode === 'create' || mode === 'import') && !pending && <>
      {mode === 'create' && <RecoveryLength strength={strength} onChange={setStrength} disabled={busy} />}
      {mode === 'import' && <label>Recovery phrase<textarea autoComplete="off" spellCheck={false} value={phrase} disabled={busy} onChange={e => setPhrase(e.target.value)} /></label>}
      <label>Browser password<input type="password" autoComplete="new-password" value={password} disabled={busy} onChange={e => setPassword(e.target.value)} /></label>
      <label>Confirm browser password<input type="password" autoComplete="new-password" value={confirmation} disabled={busy} onChange={e => setConfirmation(e.target.value)} /></label>
      <button type="button" disabled={busy} onClick={prepare}>{mode === 'create' ? 'Generate Recovery Words' : 'Review Backup'}</button>
      <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
    </>}
    {pending && <>
      <h3>Back up your recovery words</h3>
      <p>Write all {pending.split(' ').length} words in order somewhere safe. This browser is not your backup.</p>
      {!verifying && <>
        <ol aria-label="Recovery words">{pending.split(' ').map((word, i) => <li key={i}>{word}</li>)}</ol>
        <button type="button" onClick={() => setVerifying(true)}>I have written down my words</button>
      </>}
      {verifying && <>
        <label>Verify your backup<textarea autoComplete="off" spellCheck={false} value={verification} disabled={busy} onChange={e => setVerification(e.target.value)} /></label>
        <label><input type="checkbox" checked={acknowledged} disabled={busy} onChange={e => setAcknowledged(e.target.checked)} />I have stored my recovery words safely outside this browser.</label>
        {damaged && <label><input type="checkbox" checked={agreed} disabled={busy} onChange={e => setAgreed(e.target.checked)} />{DAMAGED_AGREE}{mode === 'create' && ' This is a new wallet with a new address. The old one stays closed.'}</label>}
        {otherAddress && damaged?.address ? <div role="alert">
          <p>These words belong to a different wallet.</p>
          <p>Your words: <code>{otherAddress}</code></p>
          <p>The damaged record: <code>{damaged.address}</code></p>
          <button type="button" disabled={busy} onClick={() => void activate(pending, undefined, true)}>Use the wallet of my words anyway</button>
        </div> : <button type="button" disabled={busy || !acknowledged || normalize(verification) !== pending || Boolean(damaged && !agreed)} onClick={confirmBackup}>Save and Connect Wallet</button>}
      </>}
      <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
    </>}
  </section>;
}
