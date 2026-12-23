import { IS_MAINNET } from '../config/network';
import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CheckIcon from '@mui/icons-material/Check';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import FingerprintIcon from '@mui/icons-material/Fingerprint';
import { useWallet } from '../contexts/WalletContext.jsx';
import { walletProviderManager } from '../services/walletProviders/WalletProviderManager.js';
import PhoneStationStatusCard from '../components/wallet/PhoneStationStatusCard';
import WalletEarningsPanel from '../components/wallet/WalletEarningsPanel';
import VaultSend from '../components/wallet/VaultSend';
import RecoveryPhraseBackup from '../components/wallet/RecoveryPhraseBackup';
import WalletSwitcher from '../components/wallet/WalletSwitcher';
import RemovePhraseWallet from '../components/wallet/RemovePhraseWallet';
import { WrfAlert } from '../components/DesignSystem/WrfAlert';
import WalletLeftovers from '../components/wallet/WalletLeftovers';
import MyStationsCard from '../components/wallet/MyStationsCard';
import { stationRegistrationService } from '../services/apiClient';
import { ownsServerStation } from '../services/myStationsCheck';
import { clearWalletAuthSession } from '../services/walletAuthService';
import { forgetWalletInTab } from '../services/secureWalletStorage';
import { getAuthToken } from '../services/authTokenStore';
import { tokenWallet } from '../services/walletApi';
import { loadStoredPasskey } from '../services/walletCrypto/passkeySend';
import { readUnreadableVault, readVault } from '../services/walletVault';
import { FEATURES } from '../config/features';
import { recipientStatus } from '../services/walletCrypto/recipientStatus';
import { WrfBadge } from '../components/DesignSystem/WrfBadge';
import { WrfButton } from '../components/DesignSystem/WrfButton';
import { WrfEmptyState } from '../components/DesignSystem/WrfEmptyState';
import { useIsDarkTheme } from '../theme/ThemeProvider';
import { WrfTooltip } from '../components/DesignSystem/WrfTooltip';
import { palette } from '../components/DesignSystem/tokens';
import { PASSKEY_WALLET_PATH, WALLET_SETUP_PATH } from '../config/setupPaths';

// The device-key card and sign-in load on demand; if they cannot load, the wallet page simply goes without them.
const DeviceKeyCard = lazy(() => import('../components/wallet/DeviceKeyCard').catch(() => ({ default: () => null })));
// Chain-enforced protections (12-word wallet only; flag + node gated inside the card).
const ChainProtectionsCard = lazy(() => import('../components/wallet/ChainProtectionsCard').catch(() => ({ default: () => null })));
// Post-quantum hybrid account upgrade (`pq_hybrid_sig_v1`; node-gated inside the card).
const PostQuantumCard = lazy(() => import('../components/wallet/PostQuantumCard').catch(() => ({ default: () => null })));

/** `0x7d29a4c1…6c5e0cb2`: the first 10 and last 8 characters. */
export function maskAddress(address: string): string {
  return address.length <= 20 ? address : `${address.slice(0, 10)}…${address.slice(-8)}`;
}

export const RECEIVE_CARD_ID = 'wallet-receive';
export const LOCKED_TITLE = 'Create, import or unlock your wallet';
/** Where the main wallet points people who would rather not keep a 12-word recovery phrase. */
export const PASSKEY_PROMPT = 'Prefer no recovery words?';
export const PASSKEY_LINK_LABEL = 'Use a passkey wallet';
export const LOCKED_DESCRIPTION =
  'Your wallet lives in this browser. Unlock it with your password, or create or import one to see your address and activity.';
/** With the passkey wallet served, it is the first choice and the 12-word wallet is Advanced (owner 2026-11-01). */
export const PASSKEY_LOCKED_TITLE = 'Open or create your wallet';
export const PASSKEY_LOCKED_DESCRIPTION =
  'Create one with Face ID, fingerprint or a security key: no recovery phrase to write down, no email, no password. A phrase wallet saved in this browser opens with its browser password, never with the words.';

/** A record is here but damaged. Said at once: "Create" would look as if nothing were saved. */
export const UNREADABLE_TITLE = 'A saved wallet is here but can\'t be read';
export const UNREADABLE_DESCRIPTION =
  'The copy in this browser is damaged. Your recovery words bring the wallet back. Nothing has been deleted.';

export const DEVICE_SIGNED_IN_LABEL = 'Signed in with this device';

// One silent device sign-in attempt per wallet address per page load (the
// backend rate-limits login challenges per address).
const deviceSignInTried = new Set<string>();

/**
 * Sign in with this browser's device key (a registered session key) when the
 * wallet is locked. Without a device key for `vaultAddress` this does nothing
 * and never signs. Returns the owner address once signed in.
 */
export function useDeviceSignIn(vaultAddress: string | null, unlocked: boolean): string | null {
  const [owner, setOwner] = useState<string | null>(null);
  useEffect(() => {
    if (unlocked || !vaultAddress || deviceSignInTried.has(vaultAddress)) return undefined;
    deviceSignInTried.add(vaultAddress);
    let live = true;
    import('../services/walletCrypto/deviceSession')
      .then(({ signInWithThisDevice }) => signInWithThisDevice(vaultAddress))
      .then(session => { if (live && session) setOwner(vaultAddress); })
      .catch(() => { /* Not set up, removed, or the feature is off: stay locked. */ });
    return () => { live = false; };
  }, [vaultAddress, unlocked]);
  return unlocked ? null : owner;
}

/** Only the first-party signing account (or this device's registered key) can supply this page's address. */
export default function OwnWalletAddress() {
  const { account, activeProvider, isConnected, receiveOnly, disconnectWallet } = useWallet();
  const identity = walletProviderManager.getLoginIdentity();
  const ownsAddress = isConnected && activeProvider === 'custom' && !receiveOnly
    && typeof account === 'string' && identity?.scheme === 'ed25519'
    && identity.address.toLowerCase() === account.toLowerCase()
    // Every ordinary Receive/address/QR consumer must stay behind this guard.
    // An unknown third-party address is never verified by this owner check.
    && recipientStatus(account) !== 'known-legacy-receive-only';
  const vaultAddress = readVault()?.address.toLowerCase() ?? null;
  const deviceOwner = useDeviceSignIn(vaultAddress, ownsAddress);
  const ownerAddress = ownsAddress ? account : deviceOwner;
  const navigate = useNavigate();
  const isDark = useIsDarkTheme();
  const openSetup = useCallback(() => navigate(WALLET_SETUP_PATH), [navigate]);
  const [copied, setCopied] = useState(false);
  // Read once per mount: public material only (the passkey pointer) and whether a 12-word vault exists.
  const [hasPasskey] = useState(() => Boolean(FEATURES.passkeyWallet && loadStoredPasskey()));
  const hasVault = Boolean(readVault());
  const unreadable = readUnreadableVault() !== null;
  const ownsVault = Boolean(ownerAddress && readVault()?.address.toLowerCase() === ownerAddress.toLowerCase());
  // Exact base units the earnings panel last read for this owner; null = unknown (Send then does not gate).
  const [availableUnits, setAvailableUnits] = useState<string | null>(null);
  // Multi-wallet builds: removing the 12-word wallet from this browser. The saved copy is already gone when
  // this runs; it locks the wallet (which drops its session) and re-reads the now-empty slot.
  const [, setVaultRemoved] = useState(0);
  const hasPhoneStation = useCallback(
    () => stationRegistrationService.getMobileStationStatus().then(status => status !== null), [],
  );
  // "My stations" on: a station connected from any browser also blocks removal (owner-only server read).
  const hasServerStation = useCallback(
    () => stationRegistrationService.getMyStations().then(ownsServerStation), [],
  );
  const vaultRemoved = useCallback(async () => {
    // Only the removed wallet's own session ends: another wallet signed in here stays signed in.
    if (ownsAddress) await disconnectWallet().catch(() => {});
    if (vaultAddress && tokenWallet(getAuthToken()) === vaultAddress) clearWalletAuthSession();
    if (vaultAddress) forgetWalletInTab(vaultAddress);
    setVaultRemoved(n => n + 1);
  }, [ownsAddress, disconnectWallet, vaultAddress]);
  const removeWallet = FEATURES.multiWallet && vaultAddress ? (
    <RemovePhraseWallet
      key={`remove-${vaultAddress}`}
      address={vaultAddress}
      signedIn={ownerAddress?.toLowerCase() === vaultAddress}
      hasPhoneStation={hasPhoneStation}
      hasServerStation={FEATURES.myStations ? hasServerStation : undefined}
      onRemoved={vaultRemoved}
    />
  ) : null;
  const copyAddress = useCallback(async () => {
    if (!ownerAddress) return;
    try {
      await navigator.clipboard.writeText(ownerAddress);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }, [ownerAddress]);
  const showReceive = useCallback(() => {
    document.getElementById(RECEIVE_CARD_ID)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  return (
    <Box component="section" aria-label="Your wallet" sx={{ maxWidth: 1120, mx: 'auto', px: { xs: 2, md: 3 }, py: { xs: 2, md: 3 } }}>
      {/* Passkey build: both wallets this browser holds, side by side (the passkey link moved in here). */}
      {/* A wallet that is being connected, or is held but cannot sign, is neither surely locked nor unlocked. */}
      <WalletSwitcher current="phrase" unlockedAddress={ownsAddress ? account : identity || isConnected ? undefined : null} />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 2, mb: 3 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h4" component="h1" fontWeight={700} sx={{ m: 0 }}>Your wallet</Typography>
          {ownerAddress && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.5, flexWrap: 'wrap' }}>
              <Typography
                component="span"
                title={ownerAddress}
                sx={{ fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '0.8125rem', color: palette.text.secondary }}
              >
                {maskAddress(ownerAddress)}
              </Typography>
              <WrfTooltip title={copied ? 'Copied' : 'Copy your address'}>
                <IconButton size="small" aria-label={copied ? 'Copied' : 'Copy your address'} onClick={() => void copyAddress()} sx={{ color: copied ? palette.success.main : palette.text.secondary }}>
                  {copied ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
                </IconButton>
              </WrfTooltip>
              <WrfBadge status="active" label={ownsAddress ? 'Unlocked' : DEVICE_SIGNED_IN_LABEL} />
            </Box>
          )}
        </Box>
        {ownerAddress && (
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <WrfButton variant="outline" size="md" startIcon={<QrCode2Icon fontSize="small" />} onClick={showReceive}>
              Receive
            </WrfButton>
            {FEATURES.walletSend && ownsVault
              && <VaultSend key={ownerAddress} address={ownerAddress} availableUnits={availableUnits} />}
            {/* The words are a cold backup: never needed to sign in or send, shown only behind a warning. */}
            {ownsVault && <RecoveryPhraseBackup key={`backup-${ownerAddress}`} address={ownerAddress} />}
            {ownsVault && removeWallet}
          </Box>
        )}
      </Box>

      {!ownerAddress && unreadable && (
        <WrfAlert severity="warning" title={UNREADABLE_TITLE} data-testid="wallet-unreadable">
          <Typography sx={{ mb: 1.5 }}>{UNREADABLE_DESCRIPTION}</Typography>
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
            <WrfButton variant="primary" onClick={openSetup}>Bring it back or start again</WrfButton>
            {hasPasskey && <WrfButton variant="outline" onClick={() => navigate(PASSKEY_WALLET_PATH)}>Open my passkey wallet</WrfButton>}
          </Box>
        </WrfAlert>
      )}
      {!ownerAddress && !unreadable && (
        <Box
          // One panel: the empty state's gradient covers the actions too, so the buttons sit inside it with even spacing.
          sx={{
            border: `1px solid ${isDark ? 'rgba(51, 65, 85, 0.5)' : 'rgba(148, 163, 184, 0.3)'}`,
            borderRadius: '16px',
            overflow: 'hidden',
            // The empty state's text follows the theme, so the panel behind it must too.
            background: isDark ? 'linear-gradient(135deg, #1E293B 0%, #0F172A 100%)' : 'linear-gradient(135deg, #EFF6FF 0%, #FFFFFF 100%)',
          }}
          data-testid="wallet-locked"
        >
          <WrfEmptyState
            icon={FEATURES.passkeyWallet && !IS_MAINNET ? FingerprintIcon : LockOutlinedIcon}
            title={FEATURES.passkeyWallet && !IS_MAINNET ? PASSKEY_LOCKED_TITLE : LOCKED_TITLE}
            description={FEATURES.passkeyWallet && !IS_MAINNET ? PASSKEY_LOCKED_DESCRIPTION : LOCKED_DESCRIPTION}
            sx={{ pb: 3, background: 'transparent' }}
          />
          {FEATURES.passkeyWallet && !IS_MAINNET ? (
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', justifyContent: 'center', pt: 0, pb: 5, px: 3 }} data-testid="wallet-locked-passkey-first">
              <WrfButton variant="primary" startIcon={<FingerprintIcon fontSize="small" />} onClick={() => navigate(PASSKEY_WALLET_PATH)}>
                {hasPasskey ? 'Open my passkey wallet' : 'Create with Face ID or fingerprint'}
              </WrfButton>
              {hasVault && <WrfButton variant="outline" onClick={openSetup}>Unlock phrase wallet</WrfButton>}
              <WrfButton variant="ghost" onClick={openSetup}>Advanced: phrase wallet</WrfButton>
              {hasVault && removeWallet}
            </Box>
          ) : (
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', justifyContent: 'center', pt: 0, pb: 5, px: 3 }}>
              <WrfButton variant="primary" onClick={openSetup}>
                {IS_MAINNET && !hasVault ? 'Set up a wallet with recovery words' : 'Unlock wallet'}
              </WrfButton>
              {IS_MAINNET && FEATURES.passkeyWallet && (
                <WrfButton variant="ghost" onClick={() => navigate(PASSKEY_WALLET_PATH)}>Use an existing passkey</WrfButton>
              )}
              {IS_MAINNET && hasVault && removeWallet}
              {!IS_MAINNET && <WrfButton variant="outline" onClick={openSetup}>Create new wallet</WrfButton>}
              {!IS_MAINNET && <WrfButton variant="outline" onClick={openSetup}>Import recovery phrase</WrfButton>}
            </Box>
          )}
        </Box>
      )}

      {/* S3: balance, reward totals, activity and Receive; every read is Bearer-authenticated and owner-only.
          W28: the owner's own phone station; the status read is wallet-scoped, so only an owned address asks. */}
      <WalletEarningsPanel
        onAvailableUnits={setAvailableUnits}
        ownerAddress={ownerAddress}
        aside={
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Suspense fallback={null}>
              <DeviceKeyCard ownerAddress={ownerAddress} canUnlock={!!vaultAddress && vaultAddress === ownerAddress?.toLowerCase()} />
            </Suspense>
            {FEATURES.chainProtections && ownsVault && (
              <Suspense fallback={null}>
                <ChainProtectionsCard ownerAddress={ownerAddress} />
              </Suspense>
            )}
            {ownsVault && (
              <Suspense fallback={null}>
                <PostQuantumCard
                  ownerAddress={ownerAddress}
                  hasPhoneStation={hasPhoneStation}
                  hasServerStation={FEATURES.myStations ? hasServerStation : undefined}
                />
              </Suspense>
            )}
            {FEATURES.myStations && <MyStationsCard ownerAddress={ownerAddress} />}
            <PhoneStationStatusCard ownerAddress={ownerAddress} />
          </Box>
        }
      />
      <WalletLeftovers onChanged={() => setVaultRemoved(n => n + 1)} />
    </Box>
  );
}
