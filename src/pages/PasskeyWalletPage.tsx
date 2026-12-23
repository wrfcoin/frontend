import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { WrfButton } from '../components/DesignSystem/WrfButton';
import { WrfInput } from '../components/DesignSystem/WrfInput';
import { WrfAlert } from '../components/DesignSystem/WrfAlert';
import { WrfBadge } from '../components/DesignSystem/WrfBadge';
import { WrfModal } from '../components/DesignSystem/WrfModal';
import { palette } from '../components/DesignSystem/tokens';
import { AddressQr } from '../components/wallet/WalletEarningsPanel';
import { formatBaseUnitsToWrf } from '../services/apiClient/number';
import usePublicTestnetStats from '../hooks/usePublicTestnetStats';
import { IS_MAINNET, WRFCOIN_CHAIN_ID, WRFCOIN_NETWORK_ID, assertSigningNetwork, explorerTxUrl } from '../config/network';
import FEATURES from '../config/features';
import { registerPasskey, signPasskeyTransfer, passkeyRecordAddress, passkeyRpId, isWrfcoinPasskeyRpId, type PasskeyAuthenticatorChoice, type PasskeyCredentialRecord } from '../services/walletCrypto/passkey';
import { wrfToBaseUnits } from '../services/walletCrypto/transferPayload';
import { recipientStatus } from '../services/walletCrypto/recipientStatus';
import AddressBookButton, { ContactPicks, useRecipientGuard } from '../components/wallet/AddressBook';
import { clearStoredPasskey, getPasskeyNonce, loadStoredPasskey, saveStoredPasskey, submitPasskeyTransfer } from '../services/walletCrypto/passkeySend';
import { SendUnclearError } from '../services/walletCrypto/sendOutcome';
import { assertCanSend, SendWaitsError } from '../services/walletCrypto/pendingSend';
import { usePendingSend } from '../hooks/usePendingSend';
import PendingSendNotice from '../components/wallet/PendingSendNotice';
import { getPasskeyPublicBalance } from '../services/walletCrypto/passkeyBalance';
import { PasskeyFaucetPanel } from '../components/wallet/PasskeyFaucetPanel';
import PasskeyUseExisting from '../components/wallet/PasskeyUseExisting';
import NotifyMe from '../components/explorer/NotifyMe';
import WalletSwitcher, { shortAddress } from '../components/wallet/WalletSwitcher';
import { WALLETS_CHANGED_EVENT } from '../components/wallet/activeWallet';
import { stationBound } from '../services/stationBoundWallets';
import { useOwnedFirstPartyAddress } from '../hooks/useOwnedFirstPartyAddress';
import { UNSUPPORTED_MESSAGE, SECURITY_KEY_UNSUPPORTED_MESSAGE } from './passkeyMessages';
import { WALLET_SETUP_PATH } from '../config/setupPaths';

const mono = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const LAUNCH_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export type PasskeyBalanceView = { kind: 'loading' } | { kind: 'unavailable' } | { kind: 'ready'; units: string; height: number };

/** Last four characters of the address, lower-cased: what a person types to confirm forgetting the account. */
export function addressTail(address: string): string {
  return address.slice(-4).toLowerCase();
}

/**
 * Read the account's spendable balance from the public balance route (no login). Any failure, including
 * the route being switched off (404), is "unavailable" and never replaced by a number. Each read (a new
 * address or `refreshKey`) clears the previous number first, so an old balance is never shown as current.
 */
export const PASSKEY_BALANCE_REFRESH_MS = 30_000;

export function usePasskeyBalance(address: string | null, refreshKey = 0): PasskeyBalanceView {
  const [view, setView] = useState<PasskeyBalanceView>({ kind: 'loading' });
  const latest = useRef(0);
  useEffect(() => {
    if (!address) return undefined;
    const mine = ++latest.current;
    let inFlight = false;
    const read = () => {
      if (inFlight || latest.current !== mine) return;
      inFlight = true;
      setView({ kind: 'loading' });
      Promise.resolve()
        .then(() => getPasskeyPublicBalance(address))
        .then(value => { if (latest.current === mine) setView({ kind: 'ready', units: value.units, height: value.height }); })
        .catch(() => { if (latest.current === mine) setView({ kind: 'unavailable' }); })
        .finally(() => { inFlight = false; });
    };
    read();
    // Two reads per minute while visible; never overlap reads or keep a hidden tab polling.
    const timer = setInterval(() => { if (document.visibilityState === 'visible') read(); }, PASSKEY_BALANCE_REFRESH_MS);
    return () => { latest.current += 1; clearInterval(timer); };
  }, [address, refreshKey]);
  return view;
}

function unitsOf(amount: string): bigint | null {
  try { const v = wrfToBaseUnits(amount); return v > 0n ? v : null; } catch { return null; }
}

/** This page has no list of transfers. */
export const BALANCE_NOTE = 'Your balance above changes once the transfer is in a block.';
export const NOT_ACTIVE_MESSAGE = 'Passkey transfers are not active on the chain yet. Nothing was sent.';
export { UNSUPPORTED_MESSAGE, SECURITY_KEY_UNSUPPORTED_MESSAGE } from './passkeyMessages';
export const SECURITY_KEY_NOTE = 'A security key needs the physical key, a touch and its PIN every time you send. If you lose the key you lose the account: there is no recovery yet, so keep only small amounts on it.';
/** Where passkey accounts that carry over live: the wrfcoin.com page. */
export const CANONICAL_PASSKEY_URL = 'https://wrfcoin.com/wallet/passkey';
/** Shown above the create buttons on any host that is not wrfcoin.com (a preview or Tailscale name). */
export const PREVIEW_HOST_NOTE = 'Passkey accounts made here are a preview and will not carry over to wrfcoin.com; use';

/** The sentence that says which site the passkey belongs to, for the RP ID actually in use. */
export function passkeySiteSentence(rpId: string): string {
  return isWrfcoinPasskeyRpId(rpId)
    ? 'The passkey is tied to "wrfcoin.com": wrfcoin.com and www.wrfcoin.com open the same account.'
    : `The passkey is tied to this site ("${rpId}"): another address, such as www versus the bare domain, is a different account.`;
}

/** Said next to the buttons, because the two look alike and only one of them keeps your address. */
export const CREATE_OR_EXISTING_NOTE = '"Create" makes a new wallet with a different address, even if you already have a passkey. "Use an existing passkey" opens the wallet you already have.';

/** Every error but SendUnclearError and SendWaitsError: the transfer was not posted, or the answer refused it. */
function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (message === 'PASSKEY_NOT_ACTIVE') return NOT_ACTIVE_MESSAGE;
  if (message === 'NO_FUNDS') return 'This account has no funds yet. Nothing was sent.';
  if (message === 'EXCEEDS_AVAILABLE') return 'That is more than the available balance. Nothing was sent.';
  if (message === 'PASSKEY_AUTHORIZATION_INVALID') return 'The chain rejected the passkey signature. Nothing was sent.';
  if (message === 'PASSKEY_WALLET_UNAVAILABLE') return 'The passkey wallet is switched off.';
  if (/NotAllowed|cancel/i.test(`${(error as any)?.name ?? ''} ${message}`)) return 'The passkey prompt was cancelled.';
  return 'Nothing was sent. Check the address and amount, then try again.';
}

/** Passkey wallet preview (flag VITE_ENABLE_PASSKEY_WALLET). The account lives in the device's authenticator, not a recovery phrase. */
export default function PasskeyWalletPage({ hostname = window.location.hostname }: { hostname?: string } = {}) {
  const [record, setRecord] = useState<PasskeyCredentialRecord | null>(() => loadStoredPasskey());
  // A new passkey uses the host's RP ID; a saved one keeps the RP ID it was made with (its address depends on it).
  const newRpId = passkeyRpId(hostname);
  const rpId = record?.rpId ?? newRpId;
  const previewHost = !isWrfcoinPasskeyRpId(newRpId);
  const [busy, setBusy] = useState<false | PasskeyAuthenticatorChoice | 'send'>(false);
  const [error, setError] = useState<string | null>(null);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  // True from the first "Use an existing passkey" touch until that flow ends: nothing else may prompt or change the wallet.
  const [recovering, setRecovering] = useState(false);
  const locked = busy !== false || recovering;
  const address = useMemo(() => (record ? passkeyRecordAddress(record) : null), [record]);
  const [balanceRead, setBalanceRead] = useState(0);
  // This account's last send, also from another tab or before a reload: a new one waits for it.
  const pending = usePendingSend(address, getPasskeyNonce);
  const pendingPassed = pending.view === 'passed';
  useEffect(() => {
    if (!pendingPassed) return;
    setBalanceRead(n => n + 1);
  }, [pendingPassed]);
  const unlockedPhraseAddress = useOwnedFirstPartyAddress();
  const balance = usePasskeyBalance(address, balanceRead);
  const chain = usePublicTestnetStats();
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typedTail, setTypedTail] = useState('');
  const availableUnits = balance.kind === 'ready' ? BigInt(balance.units) : null;
  const requested = unitsOf(amount);
  const noFunds = availableUnits === 0n;
  const exceeds = availableUnits !== null && requested !== null && requested > availableUnits;
  const balanceText = balance.kind === 'ready' ? formatBaseUnitsToWrf(balance.units) : null;
  // App-level allowlist (device-only, opt-in): the same guard as the 12-word wallet's Send.
  const guard = useRecipientGuard();
  const allowlistRefusal = to.trim() ? guard.refusal(to) : null;

  const copyAddress = useCallback(async () => {
    if (!address) return;
    try { await navigator.clipboard.writeText(address); setCopied('copied'); setTimeout(() => setCopied('idle'), 2000); }
    catch { setCopied('failed'); }
  }, [address]);

  // Called once the saved record is written: the wallet button in the header reads it again.
  const showRecord = useCallback((next: PasskeyCredentialRecord | null) => {
    setRecord(next);
    window.dispatchEvent(new Event(WALLETS_CHANGED_EVENT));
  }, []);

  const create = useCallback(async (choice: PasskeyAuthenticatorChoice) => {
    setBusy(choice); setError(null); setOpened(false);
    try {
      const created = await registerPasskey(newRpId, 'WRFCoin passkey wallet', undefined, choice);
      saveStoredPasskey(created);
      showRecord(created);
    } catch (e) {
      setError(/NotAllowed|cancel/i.test(`${(e as any)?.name ?? ''}`) ? describeError(e)
        : choice === 'security-key' ? SECURITY_KEY_UNSUPPORTED_MESSAGE : UNSUPPORTED_MESSAGE);
    } finally { setBusy(false); }
  }, [newRpId, showRecord]);

  const openExisting = useCallback((found: PasskeyCredentialRecord) => {
    saveStoredPasskey(found);
    showRecord(found);
    setTo(''); setAmount(''); setSent(null); setError(null); setOpened(true);
  }, [showRecord]);

  const faucetClaimed = useCallback(() => {
    setBalanceRead(n => n + 1);
  }, []);

  const send = useCallback(async () => {
    if (!record || !address || pending.blocks) return;
    setBusy('send'); setError(null); setSent(null);
    // Unless it was changed meanwhile. Done with the result, not later: another tab may already know the account moved on.
    const clearAmount = () => setAmount(current => (current === amount ? '' : current));
    try {
      if (noFunds) throw new Error('NO_FUNDS');
      if (exceeds) throw new Error('EXCEEDS_AVAILABLE');
      if (!LAUNCH_ADDRESS.test(to.trim()) || recipientStatus(to.trim()) === 'known-legacy-receive-only') throw new Error('bad recipient');
      const refusal = guard.refusal(to, Date.now());
      if (refusal) { setError(refusal); return; }
      if (!WRFCOIN_CHAIN_ID) throw new Error('Signing chain is not configured');
      assertSigningNetwork(WRFCOIN_CHAIN_ID, WRFCOIN_NETWORK_ID);
      const amountBaseUnits = wrfToBaseUnits(amount);
      if (amountBaseUnits <= 0n) throw new Error('bad amount');
      const accountNonce = await getPasskeyNonce(address);
      assertCanSend(address, accountNonce);
      const nonce = BigInt(accountNonce);
      const body = await signPasskeyTransfer(record, {
        chainId: WRFCOIN_CHAIN_ID, networkId: WRFCOIN_NETWORK_ID, from: address, to: to.trim().toLowerCase(), amountBaseUnits, nonce,
      });
      const result = await submitPasskeyTransfer(body);
      setSent(result.txHash);
      clearAmount();
      setBalanceRead(n => n + 1);
    } catch (e) {
      // Both are shown by the notice about the last send, and the next one always starts with a new amount.
      if (e instanceof SendUnclearError || e instanceof SendWaitsError) clearAmount();
      else setError(describeError(e));
    } finally { setBusy(false); }
  }, [record, address, pending.blocks, to, amount, noFunds, exceeds, guard]);

  // Multi-wallet builds: a wallet that owns a station is not removable (owner ruling 2026-10-28). Read when
  // the dialog opens, from this browser's public station record.
  const stationRecord = FEATURES.multiWallet && confirmOpen && address !== null ? stationBound(address) : null;
  const ownsStation = Boolean(stationRecord?.bound);
  const stationRecordUnreadable = Boolean(stationRecord && !stationRecord.bound && stationRecord.unreadable);
  const forget = useCallback(() => { clearStoredPasskey(); showRecord(null); setSent(null); setError(null); setOpened(false); setConfirmOpen(false); setTypedTail(''); }, [showRecord]);
  const tailOk = address !== null && typedTail.trim().toLowerCase() === addressTail(address);

  return (
    <Box component="section" aria-label="Passkey wallet" sx={{ maxWidth: 640, mx: 'auto', px: { xs: 2, md: 3 }, py: { xs: 2, md: 3 } }}>
      {/* Re-read when the passkey changes (created, opened or forgotten here). */}
      <WalletSwitcher key={address ?? 'none'} current="passkey" unlockedAddress={unlockedPhraseAddress} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.5 }}>
        <Typography variant="h4" component="h1" fontWeight={700} sx={{ m: 0 }}>Passkey wallet</Typography>
        <WrfBadge status="info" label="Preview" />
      </Box>
      <Typography sx={{ color: palette.text.secondary, mb: 3 }}>
        Your account is a passkey: on this device, unlocked with your fingerprint, face or screen lock, or on a hardware security key you plug in or tap. There is no recovery phrase to write down. <span data-testid="passkey-site">{passkeySiteSentence(rpId)}</span> If you lose the passkey, the account cannot be recovered.
      </Typography>

      {!record && (
        <Box sx={{ display: 'grid', gap: 1.5, justifyItems: 'start' }}>
          {IS_MAINNET ? (
            <>
              <Typography>Use an existing passkey here. For a new mainnet wallet, <a href={WALLET_SETUP_PATH}>start with recovery words</a>.</Typography>
              {previewHost && (
                <Typography data-testid="passkey-preview-host" sx={{ color: palette.text.secondary }}>
                  A passkey for wrfcoin.com cannot open your wallet on this preview address. Use the site where you registered it.
                </Typography>
              )}
            </>
          ) : (
            <>
              {previewHost && (
                <Typography data-testid="passkey-preview-host" sx={{ color: palette.text.secondary }}>
                  {PREVIEW_HOST_NOTE} <a href={CANONICAL_PASSKEY_URL}>{CANONICAL_PASSKEY_URL}</a>.
                </Typography>
              )}
              <Typography data-testid="passkey-create-or-existing" sx={{ fontWeight: 600 }}>{CREATE_OR_EXISTING_NOTE}</Typography>
              <WrfButton variant="primary" onClick={() => void create('any')} disabled={locked} data-testid="passkey-create">
                {busy === 'any' ? 'Waiting for your device…' : 'Create passkey account'}
              </WrfButton>
              <WrfButton variant="outline" onClick={() => void create('security-key')} disabled={locked} data-testid="passkey-create-security-key">
                {busy === 'security-key' ? 'Touch your security key…' : 'Create on a security key (YubiKey)'}
              </WrfButton>
              <Typography variant="body2" data-testid="passkey-security-key-note" sx={{ color: palette.text.secondary }}>
                {SECURITY_KEY_NOTE}
              </Typography>
            </>
          )}
          <PasskeyUseExisting rpId={newRpId} current={null} disabled={busy !== false} onOpen={openExisting} onActiveChange={setRecovering} />
        </Box>
      )}

      {record && address && (
        <Box sx={{ display: 'grid', gap: 2 }}>
          {opened && <WrfAlert severity="success" data-testid="passkey-opened">Wallet opened from your existing passkey. Check that this is the address you expect: a different passkey is a different wallet.</WrfAlert>}
          <Box>
            <Typography variant="overline" sx={{ color: palette.text.secondary }}>Your address</Typography>
            <Typography data-testid="passkey-address" sx={{ fontFamily: mono, fontSize: '0.8125rem', wordBreak: 'break-all' }}>{address}</Typography>
            <Typography variant="caption" sx={{ color: palette.text.secondary }}>Fund this address to start.</Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', mt: 1.5 }}>
              <AddressQr value={address} size={132} />
              <Box sx={{ display: 'grid', gap: 0.75 }}>
                <WrfButton variant="outline" size="sm" onClick={() => void copyAddress()} data-testid="passkey-copy">
                  {copied === 'copied' ? 'Copied' : 'Copy address'}
                </WrfButton>
                <Typography role="status" variant="caption" sx={{ color: palette.text.secondary }}>
                  {copied === 'copied' ? 'Address copied to the clipboard.' : copied === 'failed' ? 'Copy is not available here: select the address and copy it.' : 'Scan the code or copy the address to receive.'}
                </Typography>
              </Box>
            </Box>
          </Box>
          <Box data-testid="passkey-balance">
            <Typography variant="overline" sx={{ color: palette.text.secondary }}>Available balance</Typography>
            <Typography sx={{ fontWeight: 600 }}>
              {balance.kind === 'loading' ? 'Loading…' : balanceText !== null ? `${balanceText} WRF` : 'Unavailable'}
            </Typography>
            {balance.kind === 'ready' && (
              <Typography variant="caption" component="p" sx={{ color: palette.text.secondary, m: 0 }} data-testid="passkey-balance-height">
                Read at block {balance.height.toLocaleString('en-US')}.
              </Typography>
            )}
            {balance.kind === 'unavailable' && (
              <Typography variant="caption" sx={{ color: palette.text.secondary }}>
                The balance could not be read right now. Nothing is guessed: the chain checks the amount when you send.
              </Typography>
            )}
            <WrfButton variant="outline" size="sm" onClick={() => setBalanceRead(n => n + 1)} disabled={locked || balance.kind === 'loading'} data-testid="passkey-balance-refresh">
              Refresh balance
            </WrfButton>
            <Typography variant="caption" component="p" sx={{ color: palette.text.secondary, mt: 0.5 }}>
              Checks every 30 seconds while this page is visible. A transfer changes the balance after it is included in a block.
            </Typography>
            <Typography variant="caption" component="p" sx={{ color: palette.text.secondary, m: 0 }} data-testid="passkey-activation">
              {IS_MAINNET ? null : 'Passkey sending is live on this testnet. '}
              {chain.blockHeight !== null ? `Current block: ${chain.blockHeight.toLocaleString('en-US')}.` : 'Current block: unavailable.'}
            </Typography>
          </Box>
          <PasskeyFaucetPanel key={address} address={address} onClaimed={faucetClaimed} />
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', justifyContent: 'space-between' }}>
            <ContactPicks onPick={setTo} disabled={busy !== false} />
            <AddressBookButton size="sm" />
          </Box>
          {FEATURES.multiWallet && (
            <Typography variant="body2" sx={{ color: palette.text.secondary }} data-testid="passkey-send-from">
              Sending from your passkey wallet <span title={address} style={{ fontFamily: mono }}>{shortAddress(address)}</span>.
            </Typography>
          )}
          <WrfInput label="Recipient address" value={to} onChange={(e) => setTo(e.target.value)} placeholder="0x…" autoComplete="off" inputProps={{ style: { fontFamily: mono } }} />
          <WrfInput label="Amount (WRF)" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" autoComplete="off" />
          {allowlistRefusal && <WrfAlert severity="error" data-testid="passkey-allowlist-refusal">{allowlistRefusal}</WrfAlert>}
          {busy !== 'send' && <PendingSendNotice view={pending.view} saved={pending.saved} lookAt="your balance" note={BALANCE_NOTE} onDismiss={pending.dismiss} />}
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
            <WrfButton variant="primary" onClick={() => void send()} disabled={locked || pending.blocks || !to.trim() || !amount.trim() || noFunds || exceeds || Boolean(allowlistRefusal)}>
              {busy === 'send' ? 'Waiting for your device…' : 'Send with passkey'}
            </WrfButton>
            <WrfButton variant="outline" onClick={() => { setTypedTail(''); setConfirmOpen(true); }} disabled={locked}>Forget on this device</WrfButton>
          </Box>
          {noFunds && <Typography role="status" variant="caption" sx={{ color: palette.text.secondary }}>This account has no funds yet, so sending is off.</Typography>}
          {exceeds && <WrfAlert severity="error" role="alert">That is more than the available balance.</WrfAlert>}
          <PasskeyUseExisting rpId={newRpId} current={record} disabled={busy !== false} onOpen={openExisting} onActiveChange={setRecovering} />
        </Box>
      )}

      {address && FEATURES.passkeyBondPayout && (
        <Typography variant="body2" sx={{ mt: 2 }} data-testid="passkey-bond-payout-link">
          Running a node? <RouterLink to="/wallet/passkey/bond-payout">Approve this wallet as a node bond's payout account</RouterLink>.
        </Typography>
      )}

      {address && (
        <Typography variant="body2" sx={{ mt: 2, color: palette.text.secondary }} data-testid="passkey-forecast-note">
          Passkeys can't sign a forecast yet. To make forecasts, use a <a href={WALLET_SETUP_PATH}>phrase wallet</a>, then go to <a href="/forecast/new">Make a forecast</a>.
        </Typography>
      )}

      {address && <NotifyMe key={address} address={address} title="Notify me about payouts" />}

      <WrfModal
        open={confirmOpen && address !== null}
        onClose={() => { setConfirmOpen(false); setTypedTail(''); }}
        maxWidth="sm"
        fullWidth
        title="Forget this passkey account?"
        actions={(
          <>
            <WrfButton variant="ghost" onClick={() => { setConfirmOpen(false); setTypedTail(''); }}>Keep it</WrfButton>
            <WrfButton variant="primary" onClick={forget} disabled={!tailOk || ownsStation} data-testid="passkey-forget-confirm">Forget this account</WrfButton>
          </>
        )}
      >
        {ownsStation && (
          <WrfAlert severity="warning" sx={{ mb: 1.5 }} data-testid="passkey-forget-station-bound">
            This wallet owns a weather station, so it cannot be forgotten on this device. The station stays with this wallet.
          </WrfAlert>
        )}
        {stationRecordUnreadable && (
          <WrfAlert severity="info" sx={{ mb: 1.5 }} data-testid="passkey-forget-record-unreadable">
            This browser's record of connected stations could not be read, so it could not be checked. If this wallet owns a station, the station stays with it: keep the passkey.
          </WrfAlert>
        )}
        <Typography sx={{ mb: 1.5 }}>
          This removes the pointer to your passkey account from this device. To open it here again you need the same passkey: choose "Use an existing passkey". If that passkey is gone too, the account cannot be recovered, and any funds sent to it stay on the chain but cannot be spent.
        </Typography>
        <Typography sx={{ mb: 1.5 }}>
          To confirm, type the last 4 characters of your address: <strong data-testid="passkey-forget-hint" style={{ fontFamily: mono }}>{address ? addressTail(address) : ''}</strong>
        </Typography>
        <WrfInput
          label="Last 4 characters"
          value={typedTail}
          onChange={(e) => setTypedTail(e.target.value)}
          autoComplete="off"
          inputProps={{ 'data-testid': 'passkey-forget-tail', maxLength: 8, style: { fontFamily: mono } }}
        />
      </WrfModal>

      {error && <WrfAlert severity="error" sx={{ mt: 2 }}>{error}</WrfAlert>}
      {sent && <SentReference hash={sent} />}
    </Box>
  );
}

/** After a send: the reference opens the site's transaction page, which says "Waiting" until the next block. */
export function SentReference({ hash }: { hash: string }) {
  const url = explorerTxUrl(hash);
  const ref = <span style={{ fontFamily: mono, wordBreak: 'break-all' }}>{hash}</span>;
  return (
    <WrfAlert severity="success" sx={{ mt: 2 }} data-testid="passkey-sent">
      Submitted. Reference:{' '}
      {url ? <a href={url} target="_blank" rel="noreferrer" data-testid="passkey-sent-link">{ref}</a> : ref}
      {url ? <> It can take about a minute to show in a block.</> : null}
    </WrfAlert>
  );
}
