import React, { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import SendIcon from '@mui/icons-material/Send';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CheckIcon from '@mui/icons-material/Check';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { BALANCE_CHANGED_MESSAGE, QUOTE_CHANGED_MESSAGE, previewVaultTransfer, readAccountNonce, submitVaultTransfer, type TransferPreview } from '../../services/walletCrypto/vaultTransfer';
import {
  fetchTaggedKeyStatus,
  suiteFromTaggedKeyStatus,
  type TaggedKeyStatus,
} from '../../services/walletCrypto/pqWalletClient';
import { SendUnclearError } from '../../services/walletCrypto/sendOutcome';
import { SendWaitsError } from '../../services/walletCrypto/pendingSend';
import { usePendingSend } from '../../hooks/usePendingSend';
import PendingSendNotice from './PendingSendNotice';
import { wrfToBaseUnits } from '../../services/walletCrypto/transferPayload';
import { recipientStatus, LEGACY_RECIPIENT_MESSAGE, UNKNOWN_RECIPIENT_MESSAGE } from '../../services/walletCrypto/recipientStatus';
import {
  checkThisDeviceCanSend,
  deviceFallbackMessage,
  errorCode,
  submitDeviceTransfer,
  DeviceSendRefusedError,
  type DeviceSendDecision,
} from '../../services/walletCrypto/deviceSession';
import { WrfModal } from '../DesignSystem/WrfModal';
import { WrfInput } from '../DesignSystem/WrfInput';
import { WrfButton } from '../DesignSystem/WrfButton';
import { WrfAlert } from '../DesignSystem/WrfAlert';
import { WrfBadge } from '../DesignSystem/WrfBadge';
import { palette } from '../DesignSystem/tokens';
import { FEATURES } from '../../config/features';
import AddressBookButton, { ContactPicks, useRecipientGuard } from './AddressBook';
import { useChainProtections, useNow } from '../../services/walletCrypto/useChainProtections';
import {
  allowlistDecision,
  securityKeySpendCoSigner,
  KEY_CANCELLED_MESSAGE,
  KEY_WRONG_SITE_MESSAGE,
  type AllowlistDecision,
} from '../../services/walletCrypto/protections';
import { formatCountdown } from '../../services/walletCrypto/chainProtections';
import { IS_MAINNET } from '../../config/network';

const decimal = (units: string) => `${BigInt(units) / 100000000n}.${(BigInt(units) % 100000000n).toString().padStart(8, '0')}`;
const mono = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const mask = (address: string) => (address.length <= 20 ? address : `${address.slice(0, 10)}…${address.slice(-8)}`);

/** The form knows the available balance; a transfer it cannot cover is refused before any preview. */
export const ZERO_BALANCE_MESSAGE = IS_MAINNET
  ? 'Nothing to send yet: this wallet has 0 WRF available. WRF arrives as weather-station rewards or as a transfer to this address.'
  : 'Nothing to send yet: this wallet has 0 WRF available. Testnet WRF arrives as weather rewards or as a transfer to this address.';
export const EXCEEDS_AVAILABLE_MESSAGE = 'Amount exceeds the available balance.';
/** The amount fits, but not with the burned network fee on top. */
export const exceedsWithFeeMessage = (fee: string) =>
  `Amount plus the network fee (${fee} WRF, burned) exceeds the available balance. Send a little less.`;
/** No valid fee quote: nothing can be confirmed until the node's fee is known. */
export const FEE_UNAVAILABLE_MESSAGE = 'The network fee could not be read, so this transfer cannot be checked against your balance. Try again in a moment.';
/** No balance read: amount + fee cannot be checked, so nothing can be confirmed. */
export const BALANCE_UNKNOWN_MESSAGE = 'Your available balance could not be read, so this transfer cannot be checked. Reload the wallet and try again.';
/** Messages from the last check before submit that are safe to show as they are (they ask for a fresh review). */
const REVIEW_AGAIN_MESSAGES = new Set([QUOTE_CHANGED_MESSAGE, BALANCE_CHANGED_MESSAGE]);
/** Review row for the network fee: what the node reported, never a guess. */
export function networkFeeLabel(feeBaseUnits: string | undefined, decimal: (units: string) => string): string {
  if (feeBaseUnits === undefined) return 'Not reported by the network';
  return feeBaseUnits === '0' ? 'None' : `${decimal(feeBaseUnits)} WRF (burned)`;
}
/** Base units the amount field represents, or null when it is empty or not a valid WRF amount. */
function amountUnits(amount: string): bigint | null {
  if (!amount.trim()) return null;
  try { return wrfToBaseUnits(amount); } catch { return null; }
}
export const PREPARE_FAILED_MESSAGE =
  'Unable to prepare transfer. Check the full address, amount (up to 8 decimals), and wallet connection.';
export const DEVICE_SIGNS_MESSAGE = 'This device signs this send. No password needed.';
/** The chain allowlist refuses this recipient; shown before anything is signed. */
export const CHAIN_ALLOWLIST_BLOCKED_MESSAGE =
  'This address is not on your send allowlist, so the network would refuse this send. Add it under Account protection first; new addresses wait before they can receive.';
export const chainAllowlistPendingMessage = (msLeft: number) =>
  `This address is waiting to join your send allowlist. You can send to it in ${formatCountdown(msLeft)}.`;
export const SECURITY_KEY_SEND_MESSAGE = 'Your YubiKey must approve this send: after your password it asks for a touch and PIN.';

/** The refusal text for a chain allowlist decision, or null when the send may go ahead. */
function chainRefusal(decision: AllowlistDecision, now: number): string | null {
  if (decision.kind === 'blocked') return CHAIN_ALLOWLIST_BLOCKED_MESSAGE;
  if (decision.kind === 'pending') return chainAllowlistPendingMessage(decision.etaMs - now);
  return null;
}
/** The transfer was not posted, or the answer refused it. */
export const NOT_SENT_MESSAGE = 'Nothing was sent. Check the details, review again and re-enter your password.';
/** Unclear, or stopped because an earlier send comes first: PendingSendNotice says so. */
const shownByNotice = (e: unknown) => e instanceof SendUnclearError || e instanceof SendWaitsError;
export const ACTIVITY_NOTE = 'Recent activity shows a transfer only once it is in a block.';

function CopyHash({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <IconButton
      size="small"
      aria-label={copied ? 'Copied' : 'Copy submission identifier'}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
      sx={{ color: copied ? palette.success.main : palette.text.secondary }}
    >
      {copied ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
    </IconButton>
  );
}

const dtSx = { fontSize: '0.8125rem', color: palette.text.secondary, m: 0 } as const;
const ddSx = { fontSize: '0.8125rem', m: 0, overflowWrap: 'anywhere', textAlign: 'right' } as const;

/**
 * The Send flow (S9), as a modal over the wallet page: form → review + password → submitted.
 * The password is read from an uncontrolled input once and cleared before any await.
 */
export default function VaultSend({ address, availableUnits }: { address: string; availableUnits?: string | null }) {
  const [open, setOpen] = useState(false);
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [preview, setPreview] = useState<TransferPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hash, setHash] = useState('');
  // This wallet's last send, also from another tab or before a reload: a new review waits for it.
  const pending = usePendingSend(address.toLowerCase(), readAccountNonce);
  const pendingPassed = pending.view === 'passed';
  // The amount in the form is the one last sent, not typed since.
  const amountAlreadySent = useRef(false);
  useEffect(() => { if (pendingPassed && amountAlreadySent.current) setAmount(''); }, [pendingPassed]);
  // Whether this browser's device key (a session key with limits) can sign the reviewed send by itself.
  const [device, setDevice] = useState<DeviceSendDecision | null>(null);
  const [taggedKey, setTaggedKey] = useState<TaggedKeyStatus | null>(null);
  const password = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open || !address) return;
    let active = true;
    fetchTaggedKeyStatus(address)
      .then((s) => { if (active) setTaggedKey(s); })
      .catch(() => { if (active) setTaggedKey(null); });
    return () => { active = false; };
  }, [open, address]);
  const hybridPqSuite = suiteFromTaggedKeyStatus(taggedKey);
  const inFlight = useRef(false);
  const knownLegacy = recipientStatus(recipient) === 'known-legacy-receive-only';
  // App-level allowlist (device-only, opt-in): refuses recipients outside the address book before any preview.
  const guard = useRecipientGuard();
  const allowlistRefusal = recipient.trim() ? guard.refusal(recipient) : null;
  // Chain-enforced protections (flag + node gated; null reads change nothing).
  const protections = useChainProtections(address);
  const chainCheck = (to: string, now = Date.now()) =>
    (/^0x[0-9a-fA-F]{40}$/.test(to.trim()) ? chainRefusal(allowlistDecision(protections.allowlist, address, to, protections.fetchedAt), now) : null);
  // Ticks once a second only while the send form is open on an account whose list is in force.
  const now = useNow(open && protections.allowlist?.allowlist.in_force === true);
  const chainAllowlistRefusal = chainCheck(recipient, now);
  const keys = protections.securityKey?.required_to_spend ? protections.securityKey.keys : [];
  const keyRequired = keys.length > 0;
  const contactName = guard.contactName(recipient);
  const availableBase = availableUnits != null && /^\d+$/.test(availableUnits) ? BigInt(availableUnits) : null;
  const requested = amountUnits(amount);
  const zeroBalance = availableBase === 0n;
  const exceedsAvailable = availableBase !== null && requested !== null && requested > availableBase;
  const review = async () => {
    if (inFlight.current || pending.blocks) return;
    if (knownLegacy) { setError(LEGACY_RECIPIENT_MESSAGE); return; }
    const refusal = guard.refusal(recipient, Date.now()) ?? chainCheck(recipient);
    if (refusal) { setError(refusal); return; }
    if (zeroBalance) { setError(ZERO_BALANCE_MESSAGE); return; }
    if (exceedsAvailable) { setError(EXCEEDS_AVAILABLE_MESSAGE); return; }
    inFlight.current = true; setBusy(true); setError('');
    try {
      const next = await previewVaultTransfer(address.toLowerCase(), recipient, amount);
      // The chain takes amount + fee from the sender: a review needs a valid fee quote and a known balance that
      // covers both, or the block refuses the transfer after it was "submitted".
      if (next.feeBaseUnits === undefined) { setError(FEE_UNAVAILABLE_MESSAGE); return; }
      if (availableBase === null) { setError(BALANCE_UNKNOWN_MESSAGE); return; }
      if (next.reviewedBalanceBaseUnits !== availableBase.toString()) { setError(BALANCE_CHANGED_MESSAGE); return; }
      if (BigInt(next.amountBaseUnits) + BigInt(next.feeBaseUnits) > availableBase) {
        setError(exceedsWithFeeMessage(decimal(next.feeBaseUnits)));
        return;
      }
      setDevice(await checkThisDeviceCanSend(next).catch(() => null));
      setPreview(next);
    }
    catch (e) {
      if (e instanceof SendWaitsError) return; // the notice about the last send says why
      setError(e instanceof Error && e.message === BALANCE_CHANGED_MESSAGE ? BALANCE_UNKNOWN_MESSAGE : PREPARE_FAILED_MESSAGE);
    }
    finally { inFlight.current = false; setBusy(false); }
  };
  // A refreshed panel must never silently change the amount left on an open review.
  const remaining = preview?.feeBaseUnits !== undefined && availableBase !== null
    && preview.reviewedBalanceBaseUnits === availableBase.toString()
    ? availableBase - BigInt(preview.amountBaseUnits) - BigInt(preview.feeBaseUnits)
    : null;
  const stale = preview !== null && (remaining === null || remaining < 0n);
  useEffect(() => {
    if (!stale) return;
    setPreview(null);
    setError(availableBase === null ? BALANCE_UNKNOWN_MESSAGE : BALANCE_CHANGED_MESSAGE);
  }, [stale, availableBase]);

  const confirmWithDevice = async () => {
    if (!preview || inFlight.current || stale) return;
    inFlight.current = true; setBusy(true); setError('');
    try { setHash((await submitDeviceTransfer(preview, to => guard.refusal(to, Date.now()))).txHash); amountAlreadySent.current = true; setPreview(null); }
    catch (e) {
      if (shownByNotice(e)) { amountAlreadySent.current = true; setPreview(null); return; }
      if (e instanceof DeviceSendRefusedError) { setPreview(null); setError(e.message); return; }
      if (e instanceof Error && REVIEW_AGAIN_MESSAGES.has(e.message)) { setPreview(null); setError(e.message); return; }
      const code = errorCode(e);
      if (code === 'SESSION_KEY_LIMIT' || code === 'FEATURE_NOT_ACTIVE' || code === 'AUTHORIZATION_INVALID') {
        // The node said no to the device key: nothing was sent. Keep the review; ask for the password.
        setDevice({ ok: false, reason: 'refused', record: device?.record ?? null });
      } else {
        setError(NOT_SENT_MESSAGE);
        setPreview(null);
      }
    } finally { inFlight.current = false; setBusy(false); }
  };
  const confirm = async () => {
    if (!preview || inFlight.current || stale) return;
    // Checked again at the moment of signing (device key or password): the allowlist may have been turned on since the review.
    const refusal = guard.refusal(preview.to, Date.now()) ?? chainCheck(preview.to);
    if (refusal) { if (password.current) password.current.value = ''; setPreview(null); setError(refusal); return; }
    // The device path signs without a password, so it also needs the stored address book loaded (fail closed).
    // A YubiKey-protected or PQ-upgraded account never uses classical device-key auto-sign.
    if (device?.ok && guard.ready && !keyRequired && hybridPqSuite === null) { await confirmWithDevice(); return; }
    if (!password.current?.value) return;
    inFlight.current = true; setBusy(true); setError('');
    const submission = hybridPqSuite !== null
      ? submitVaultTransfer(preview, password.current.value, undefined, { hybridPqSuite })
      : keyRequired
        ? submitVaultTransfer(preview, password.current.value, securityKeySpendCoSigner(keys))
        : submitVaultTransfer(preview, password.current.value);
    password.current.value = '';
    try { setHash((await submission).txHash); amountAlreadySent.current = true; setPreview(null); }
    catch (e) {
      const message = e instanceof Error ? e.message : '';
      if (shownByNotice(e)) amountAlreadySent.current = true;
      else setError(message === KEY_CANCELLED_MESSAGE || message === KEY_WRONG_SITE_MESSAGE || REVIEW_AGAIN_MESSAGES.has(message) ? message : NOT_SENT_MESSAGE);
      setPreview(null);
    } finally { inFlight.current = false; setBusy(false); }
  };
  const close = () => {
    if (busy) return;
    setOpen(false); setPreview(null);
  };
  const openSend = () => { setOpen(true); setHash(''); setError(''); setDevice(null); };
  const deviceSigns = device?.ok === true && guard.ready && !keyRequired && hybridPqSuite === null;
  const fallbackNote = deviceFallbackMessage(device);

  const stage: 'form' | 'review' | 'submitted' = hash ? 'submitted' : preview && !stale ? 'review' : 'form';
  const title = stage === 'submitted' ? 'Transfer submitted' : stage === 'review' ? 'Review transfer' : 'Send WRF';
  const available = availableUnits != null && /^\d+$/.test(availableUnits) ? decimal(availableUnits) : null;

  const footer = stage === 'submitted' ? (
    <WrfButton variant="primary" onClick={close}>Done</WrfButton>
  ) : stage === 'review' ? (
    <>
      <WrfButton variant="ghost" disabled={busy} onClick={() => setPreview(null)}>Back</WrfButton>
      <WrfButton variant="primary" disabled={busy} loading={busy} onClick={confirm} startIcon={<SendIcon fontSize="small" />}>Confirm &amp; Send</WrfButton>
    </>
  ) : (
    <>
      <WrfButton variant="ghost" disabled={busy} onClick={close}>Cancel</WrfButton>
      <WrfButton variant="primary" onClick={review} disabled={busy || pending.blocks || knownLegacy || zeroBalance || exceedsAvailable || Boolean(allowlistRefusal) || Boolean(chainAllowlistRefusal)} loading={busy}>Review transfer</WrfButton>
    </>
  );

  return (
    <>
      <WrfButton variant="primary" size="md" startIcon={<SendIcon fontSize="small" />} onClick={openSend}>Send</WrfButton>
      <WrfModal
        open={open}
        onClose={close}
        maxWidth="sm"
        fullWidth
        aria-label="Send WRF"
        title={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            {stage === 'review' && (
              <IconButton size="small" aria-label="Back to the form" disabled={busy} onClick={() => setPreview(null)} sx={{ color: palette.text.secondary }}>
                <ArrowBackIcon fontSize="small" />
              </IconButton>
            )}
            <span>{title}</span>
          </Box>
        }
        actions={footer}
        sx={{ '& .MuiDialog-paper': { width: '100%', maxWidth: 520, m: { xs: 1, sm: 4 }, backgroundImage: 'none' } }}
      >
        {stage === 'submitted' && (
          <Box sx={{ textAlign: 'center', py: 1 }}>
            <Box
              aria-hidden="true"
              sx={{ width: 64, height: 64, borderRadius: '50%', mx: 'auto', mb: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(16, 185, 129, 0.15)', color: palette.success.main }}
            >
              <CheckIcon fontSize="large" />
            </Box>
            <Typography component="p" sx={{ fontWeight: 600, m: 0 }}>Submitted; settlement is not yet confirmed.</Typography>
            <Typography sx={{ color: palette.text.secondary, fontSize: '0.875rem', mt: 1, mb: 2 }}>
              {ACTIVITY_NOTE} That usually takes a few minutes at most.
            </Typography>
            <Box sx={{ textAlign: 'left', p: 1.5, borderRadius: '8px', backgroundColor: palette.background.row, display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography sx={{ fontSize: '0.6875rem', fontWeight: 600, color: palette.text.muted, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Submission identifier</Typography>
                <Typography component="output" aria-label="Submission identifier" sx={{ display: 'block', fontFamily: mono, fontSize: '0.75rem', overflowWrap: 'anywhere' }}>{hash}</Typography>
              </Box>
              <CopyHash value={hash} />
            </Box>
          </Box>
        )}

        {stage === 'review' && preview && remaining !== null && (
          <Box>
            <Box sx={{ textAlign: 'center', mb: 2 }}>
              <Typography sx={{ fontSize: '0.6875rem', fontWeight: 600, color: palette.text.muted, textTransform: 'uppercase', letterSpacing: '0.08em' }}>You are sending</Typography>
              <Typography component="p" sx={{ fontSize: { xs: '1.75rem', sm: '2.25rem' }, fontWeight: 700, m: 0, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                {decimal(preview.amountBaseUnits)} WRF
              </Typography>
            </Box>
            <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', columnGap: 2, rowGap: 1, m: 0, mb: 2, p: 1.5, borderRadius: '8px', backgroundColor: palette.background.row }}>
              <Typography component="dt" sx={dtSx}>Recipient</Typography>
              <Typography component="dd" sx={{ ...ddSx, fontFamily: mono }}>{preview.to}</Typography>
              {guard.contactName(preview.to) && (
                <>
                  <Typography component="dt" sx={dtSx}>Contact</Typography>
                  <Typography component="dd" sx={ddSx} data-testid="send-review-contact">{guard.contactName(preview.to)}</Typography>
                </>
              )}
              <Typography component="dt" sx={dtSx}>{FEATURES.multiWallet ? 'From phrase wallet' : 'From'}</Typography>
              <Typography component="dd" sx={{ ...ddSx, fontFamily: mono }}>{preview.from}</Typography>
              <Typography component="dt" sx={dtSx}>Recipient status</Typography>
              <Typography component="dd" sx={ddSx}>{UNKNOWN_RECIPIENT_MESSAGE}</Typography>
              <Typography component="dt" sx={dtSx}>Network fee</Typography>
              <Typography component="dd" sx={ddSx} data-testid="send-review-fee">{networkFeeLabel(preview.feeBaseUnits, decimal)}</Typography>
              <Typography component="dt" sx={dtSx}>Balance after</Typography>
              <Typography component="dd" sx={{ ...ddSx, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }} data-testid="send-review-remaining">
                {decimal(remaining.toString())} WRF
              </Typography>
              <Typography component="dt" sx={dtSx}>Base units</Typography>
              <Typography component="dd" sx={{ ...ddSx, fontFamily: mono }}>{preview.amountBaseUnits}</Typography>
              <Typography component="dt" sx={dtSx}>Nonce</Typography>
              <Typography component="dd" sx={{ ...ddSx, fontFamily: mono }}>{preview.nonce}</Typography>
              <Typography component="dt" sx={dtSx}>Chain</Typography>
              <Typography component="dd" sx={ddSx}>{preview.chainId}</Typography>
              <Typography component="dt" sx={dtSx}>Network</Typography>
              <Typography component="dd" sx={ddSx}>{preview.networkId}</Typography>
            </Box>
            <WrfAlert severity="warning" role="note" sx={{ mb: 2 }}>
              This transparent transfer reveals the sender, recipient and amount. Verify the full address; transfers cannot be reversed.
            </WrfAlert>
            {deviceSigns ? (
              <WrfAlert severity="success" role="status" data-testid="device-signs">{DEVICE_SIGNS_MESSAGE}</WrfAlert>
            ) : (
              <>
                {keyRequired && <WrfAlert severity="info" role="note" sx={{ mb: 2 }} data-testid="send-security-key">{SECURITY_KEY_SEND_MESSAGE}</WrfAlert>}
                {fallbackNote && !keyRequired && <WrfAlert severity="info" role="note" sx={{ mb: 2 }} data-testid="device-fallback">{fallbackNote}</WrfAlert>}
                <WrfInput
                  ref={password}
                  type="password"
                  label="Wallet password for this send"
                  autoComplete="off"
                  disabled={busy}
                  prefixIcon={<LockOutlinedIcon fontSize="small" />}
                  helperText="Your password signs this one transfer and is not stored."
                />
              </>
            )}
          </Box>
        )}

        {stage === 'form' && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {error && (
              <WrfAlert severity="error" title={error === NOT_SENT_MESSAGE ? 'Transfer not sent' : undefined}>
                {error}
              </WrfAlert>
            )}
            {!busy && <PendingSendNotice view={pending.view} lookAt="Recent activity and your balance" note={ACTIVITY_NOTE} onDismiss={pending.dismiss} />}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', p: 1.25, borderRadius: '8px', backgroundColor: palette.background.row, fontSize: '0.8125rem' }}>
              <Typography component="span" sx={{ fontSize: 'inherit', color: palette.text.secondary }}>{FEATURES.multiWallet ? 'From phrase wallet' : 'From'}</Typography>
              <Typography component="span" title={address} sx={{ fontSize: 'inherit', fontFamily: mono }}>{mask(address)}</Typography>
              {available !== null && (
                <>
                  <Typography component="span" sx={{ fontSize: 'inherit', color: palette.text.muted }}>·</Typography>
                  <Typography component="span" sx={{ fontSize: 'inherit', color: palette.text.secondary }}>Available</Typography>
                  <Typography component="span" sx={{ fontSize: 'inherit', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{available} WRF</Typography>
                </>
              )}
            </Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', justifyContent: 'space-between' }}>
              <ContactPicks onPick={setRecipient} disabled={busy} />
              <AddressBookButton size="sm" />
            </Box>
            <WrfInput
              label="Recipient address"
              value={recipient}
              onChange={e => setRecipient(e.target.value)}
              disabled={busy}
              error={knownLegacy}
              autoComplete="off"
              spellCheck={false}
              suffixIcon={knownLegacy ? <WrfBadge status="error" label="Legacy" /> : undefined}
              helperText={recipient && !knownLegacy ? <span role="status">{contactName ? `${contactName} (from your address book). ` : ''}{UNKNOWN_RECIPIENT_MESSAGE}</span> : ' '}
              slotProps={{ input: { sx: { fontFamily: mono, fontSize: '0.8125rem' } } }}
            />
            {knownLegacy && (
              <WrfAlert severity="error" title="Send blocked: legacy receive-only address">{LEGACY_RECIPIENT_MESSAGE}</WrfAlert>
            )}
            {allowlistRefusal && !knownLegacy && (
              <WrfAlert severity="error" title="Not in your allowlist" data-testid="send-allowlist-refusal">{allowlistRefusal}</WrfAlert>
            )}
            {chainAllowlistRefusal && !allowlistRefusal && !knownLegacy && (
              <WrfAlert severity="error" title="Not on your send allowlist" data-testid="send-chain-allowlist-refusal">{chainAllowlistRefusal}</WrfAlert>
            )}
            {zeroBalance && !knownLegacy && (
              <WrfAlert severity="info" title="No WRF to send">{ZERO_BALANCE_MESSAGE}</WrfAlert>
            )}
            {exceedsAvailable && !zeroBalance && !knownLegacy && (
              <WrfAlert severity="error" title="Amount too high">{EXCEEDS_AVAILABLE_MESSAGE} Available: {available} WRF.</WrfAlert>
            )}
            <WrfInput
              label="Amount"
              value={amount}
              onChange={e => { amountAlreadySent.current = false; setAmount(e.target.value); }}
              disabled={busy}
              inputMode="decimal"
              autoComplete="off"
              suffixIcon={<Typography component="span" sx={{ fontSize: '0.75rem', fontWeight: 600, color: palette.text.muted }}>WRF</Typography>}
              helperText="Up to 8 decimals."
              slotProps={{ htmlInput: { 'aria-label': 'Amount in WRF', inputMode: 'decimal' } }}
            />
          </Box>
        )}
      </WrfModal>
    </>
  );
}
