import RecoveryLength, { type PhraseStrength } from '../components/wallet/RecoveryLength';
import React, { useState, useEffect, lazy, Suspense, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Stepper, Step, StepLabel, Box, Typography, CircularProgress, Collapse } from '@mui/material';
import { ExpandMore, ExpandLess } from '@mui/icons-material';
import { WrfButton, WrfCard, WrfAlert, WrfInput } from '../components/DesignSystem';
import { ONBOARDING_STEPS, onboardingStepIndex, useOnboardingState } from '../hooks/useOnboardingState';
import { FAUCET_DISCLAIMER } from '../services/apiClient';
// @ts-ignore - SocialLoginButton is a .jsx file
import { SocialLoginButton } from '../components/auth/SocialLoginButton';
import FEATURES from '../config/features';
import { IS_MAINNET, NETWORK_NAME, WRFCOIN_CHAIN_ID, WRFCOIN_NETWORK_ID, faucetOpenFrom } from '../config/network';
import { MAINNET_FACTS, MAINNET_STATUS_PATH } from '../config/mainnetFacts';
import WebWalletSetup from '../components/wallet/WebWalletSetup';
import { unlockReturnPath } from './unlockReturn';

// @ts-ignore - WalletContext is a .jsx file
import { useWallet } from '../contexts/WalletContext.jsx';
import { readUnreadableVault, readVault, vaultSupported, VAULT_UNSUPPORTED_MESSAGE } from '../services/walletVault.ts';
import { registerPasskey, passkeyRpId, type PasskeyAuthenticatorChoice } from '../services/walletCrypto/passkey';
import { loadStoredPasskey, saveStoredPasskey } from '../services/walletCrypto/passkeySend';
import { SECURITY_KEY_UNSUPPORTED_MESSAGE, UNSUPPORTED_MESSAGE } from './passkeyMessages';
import { PASSKEY_WALLET_PATH, STATION_SETUP_PATH } from '../config/setupPaths';

interface WalletContextValue {
  isConnected: boolean;
  isConnecting: boolean;
  account: string | null;
  chainId: number | string | null;
  openWalletSelector: () => void;
  [key: string]: unknown;
}

const HardwareWalletIntegration = lazy(
  () => import('../components/wallet/v2/HardwareWalletSection.jsx'),
);

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** The address of the wallet this browser holds encrypted (frontend#438), or null. */
function readSavedVaultAddress(): string | null {
  return readVault()?.address ?? null;
}

/**
 * The public build (W18, owner ruling 2026-10-01): the onboarding loop is open
 * there, but social sign-in (its derived address is unverified), browser
 * wallets (EVM wallets cannot sign for the WRFCoin chain) and links to hidden
 * routes are not. Read at render time so tests can switch builds.
 */
function isPublicBuild(): boolean {
  return Boolean(FEATURES.publicReadonly) && !FEATURES.fullStudio;
}

/**
 * The faucet pays nothing until an operator funds it (testnet: around block
 * 33000). Until the build says it is open, the step says so plainly instead of
 * offering a claim that cannot succeed. Only the exact string `true` opens it.
 */
function isFaucetOpen(): boolean {
  // Never on mainnet: zero balances at genesis, coins come from rewards only.
  return faucetOpenFrom(WRFCOIN_NETWORK_ID, import.meta.env?.VITE_FAUCET_OPEN);
}

/**
 * The faucet's terms as a newcomer needs them BEFORE making a wallet. Amount and limit mirror the
 * testnet faucet service (infra testnet/docker-compose.testnet.yml: FAUCET_AMOUNT 10,
 * FAUCET_RATE_LIMIT_SECONDS 86400; ALREADY_CLAIMED is per address).
 */
export const FAUCET_TERMS = [
  'You get 10 test WRF per claim, sent to the wallet address you choose.',
  'One claim per address every 24 hours.',
  'Test coins have no value: they cannot be sold or exchanged, and the testnet may be reset.',
] as const;

// ---------------------------------------------------------------------------
// Internal sub-components (kept in-file per task spec)
// ---------------------------------------------------------------------------

/** Faucet terms, shown on the wallet step so they are read before a wallet exists. */
function FaucetTermsNotice() {
  return (
    <section data-testid="onboarding-faucet-terms" aria-label="Faucet terms" style={{ marginBottom: 16 }}>
      <WrfAlert severity="info" title="Test coins from the faucet">
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
          {FAUCET_TERMS.map(term => <li key={term}>{term}</li>)}
        </Box>
        {!isFaucetOpen() && (
          <Typography variant="body2" sx={{ mt: 1 }}>
            The faucet is not paying out yet. You can still make your wallet now.
          </Typography>
        )}
      </WrfAlert>
    </section>
  );
}

/** The mainnet build's counterpart of the faucet terms: what to know before making a wallet there. */
function MainnetFactsNotice() {
  return (
    <section data-testid="onboarding-mainnet-facts" aria-label="Before you begin on mainnet" style={{ marginBottom: 16 }}>
      <WrfAlert severity="info" title="Before you begin">
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
          {MAINNET_FACTS.map(fact => <li key={fact}>{fact}</li>)}
        </Box>
        <Typography variant="body2" sx={{ mt: 1 }}>
          <a href={MAINNET_STATUS_PATH} style={{ color: 'inherit' }}>Launch status and ways to earn</a>
        </Typography>
      </WrfAlert>
    </section>
  );
}

/** Headline and copy for the passkey path, exported so tests and the wallet page say the same thing. */
export const PASSKEY_PRIMARY_TITLE = 'Create your wallet with Face ID, fingerprint or a security key';
export const PASSKEY_PRIMARY_POINTS = [
  'No recovery phrase is created, so there are no words to write down, store or lose.',
  'Your wallet key is a passkey. It stays on this device or in your Apple, Google or Microsoft passkey manager, and it unlocks the same way your device does.',
  'WRFCoin never sees the passkey, and we never ask for your email or name. The wallet is the account.',
] as const;
export const PASSKEY_PRIMARY_NOTE =
  'This browser keeps the link to your wallet address. In another browser, open it with "Use an existing passkey" on the passkey wallet page. There is no recovery yet if the passkey is lost: '
  + (IS_MAINNET ? 'keep only small amounts on it.' : 'keep test-sized amounts on it.');
/**
 * Under the passkey create buttons: what a passkey wallet can't do yet, so a newcomer who wants to earn picks the
 * phrase wallet up front instead of finding out later. The chain can't register a passkey-owned station or take a
 * passkey-signed forecast yet; remove this line when it can.
 */
export const PASSKEY_EARNING_NOTE = IS_MAINNET
  ? 'To register a weather station on chain, or to make a practice forecast, choose the phrase wallet below: passkey wallets can\'t do those yet.'
  : 'To connect a weather station that earns rewards, or to make a forecast, choose the phrase wallet below: passkey wallets can\'t do those yet.';
/** Shown when the visitor came from /forecast/new: forecasts need the phrase wallet, so its section starts open. */
export const FORECAST_NEEDS_PHRASE =
  'Practice forecasts are unpaid. Use a wallet with 12 or 24 recovery words. Passkey wallets can\'t sign a forecast yet. '
  + 'Create or open one below and you come straight back to your forecast.';
export const PHRASE_ADVANCED_LABEL = 'Advanced: a wallet with a recovery phrase';
export const PHRASE_ADVANCED_HINT =
  'For people who want a written backup they control, or who already have recovery words. You will have to keep the words safe yourself.';

/**
 * The passkey wallet, offered first (owner GO 2026-11-01): a new person creates it here with one tap, and the
 * phrase wallet moves to the Advanced section below. The click itself calls WebAuthn so the browser still
 * sees the user's gesture; the public credential record is saved and the passkey page takes over.
 * Only offered when the build serves the passkey wallet (FEATURES.passkeyWallet).
 */
function PasskeyWalletPrimary() {
  const navigate = useNavigate();
  const [existing] = useState(() => loadStoredPasskey());
  const [busy, setBusy] = useState<false | PasskeyAuthenticatorChoice>(false);
  const [error, setError] = useState('');
  const create = useCallback(async (choice: PasskeyAuthenticatorChoice) => {
    setBusy(choice); setError('');
    try {
      const record = await registerPasskey(passkeyRpId(window.location.hostname), 'WRFCoin passkey wallet', undefined, choice);
      saveStoredPasskey(record);
      console.info('[onboarding]', 'onboarding_passkey_created');
      navigate(PASSKEY_WALLET_PATH);
    } catch (e) {
      const cancelled = /NotAllowed|cancel/i.test(`${(e as { name?: string })?.name ?? ''} ${(e as Error)?.message ?? ''}`);
      setError(cancelled ? 'The passkey prompt was closed. Nothing was created; you can try again.'
        : choice === 'security-key' ? SECURITY_KEY_UNSUPPORTED_MESSAGE : UNSUPPORTED_MESSAGE);
    } finally { setBusy(false); }
  }, [navigate]);

  if (!FEATURES.passkeyWallet) return null;
  if (existing) {
    return (
      <section data-testid="onboarding-passkey-primary" aria-label="Passkey wallet" style={{ marginBottom: 16 }}>
        <WrfCard variant="outlined" headerTitle="You already have a passkey wallet on this device">
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Open it to see your address and balance. No phrase or password is needed.
          </Typography>
          <WrfButton variant="primary" onClick={() => navigate(PASSKEY_WALLET_PATH)} data-testid="onboarding-passkey-open">
            Open my passkey wallet
          </WrfButton>
        </WrfCard>
      </section>
    );
  }
  return (
    <section data-testid="onboarding-passkey-primary" aria-label="Passkey wallet" style={{ marginBottom: 16 }}>
      <WrfCard variant="outlined" headerTitle={PASSKEY_PRIMARY_TITLE}>
        <Box component="ul" sx={{ m: 0, mb: 1.5, pl: 2.5 }}>
          {PASSKEY_PRIMARY_POINTS.map(point => <li key={point}><Typography variant="body2" component="span">{point}</Typography></li>)}
        </Box>
        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mb: 1.5 }}>
          <WrfButton variant="primary" onClick={() => void create('any')} disabled={busy !== false} data-testid="onboarding-passkey-create">
            {busy === 'any' ? 'Waiting for your device…' : 'Create with Face ID or fingerprint'}
          </WrfButton>
          <WrfButton variant="outline" onClick={() => void create('security-key')} disabled={busy !== false} data-testid="onboarding-passkey-create-security-key">
            {busy === 'security-key' ? 'Touch your security key…' : 'Use a security key (YubiKey)'}
          </WrfButton>
        </Box>
        <Typography variant="body2" sx={{ mb: 1 }} data-testid="onboarding-passkey-earning-note">
          {PASSKEY_EARNING_NOTE}
        </Typography>
        <Typography variant="body2" color="text.secondary" data-testid="onboarding-passkey-note">
          {PASSKEY_PRIMARY_NOTE}{IS_MAINNET ? '' : ' The passkey page has its own Get test coins button.'}
        </Typography>
        {error && <WrfAlert severity="error" sx={{ mt: 1.5 }}>{error}</WrfAlert>}
      </WrfCard>
    </section>
  );
}

/**
 * Mnemonic word grid - displays generated mnemonic as numbered word chips.
 */
function MnemonicGrid({ mnemonic }: { mnemonic: string }) {
  const words = mnemonic.split(' ');
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'repeat(3, 1fr)',
        gap: 1,
        my: 2,
      }}
    >
      {words.map((word, i) => (
        <Box
          key={i}
          sx={{
            py: 1,
            px: 1.5,
            bgcolor: 'background.paper',
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: 1,
            textAlign: 'center',
            fontSize: '0.8125rem',
            fontFamily: 'monospace',
          }}
        >
          {i + 1}. {word}
        </Box>
      ))}
    </Box>
  );
}

// ---------------------------------------------------------------------------
// Step 0: Wallet Setup
// ---------------------------------------------------------------------------

// Importing an EXISTING recovery phrase or private key by pasting it into the
// page was removed (security audit 2026-08-17): no legitimate site should train
// users to type a reusable wallet secret into a web form. Supported paths are
// social login (no seed), generating a fresh in-browser wallet, and connecting
// an external browser wallet that signs without ever exposing its key.
type WalletSetupMode = 'select' | 'create' | 'social';

interface WalletSetupStepProps {
  completeStep: (step: number, data: Record<string, unknown>) => void;
}

function WalletSetupStep({ completeStep }: WalletSetupStepProps) {
  const { connectWallet } = useWallet();
  const [mode, setMode] = useState<WalletSetupMode>('social');

  // --- Unlock the wallet this browser already holds (frontend#438 review P1) ---
  const [savedAddress, setSavedAddress] = useState<string | null>(() => readSavedVaultAddress());
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // --- Create wallet state ---
  const [walletName, setWalletName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mnemonic, setMnemonic] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [strength, setStrength] = useState<PhraseStrength>(256);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const handleGenerateMnemonic = useCallback(async () => {
    try {
      const { walletManager } = await import('../utils/walletUtils.ts');
      const phrase = await walletManager.generateNewMnemonic(strength);
      setMnemonic(phrase);
    } catch (err) {
      setCreateError('Failed to generate mnemonic. Please try again.');
    }
  }, [strength]);

  const handleCreateWallet = useCallback(async () => {
    setCreateError('');

    if (!walletName.trim()) {
      setCreateError('Wallet name is required.');
      return;
    }
    if (password.length < 8) {
      setCreateError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setCreateError('Passwords do not match.');
      return;
    }
    if (!mnemonic) {
      setCreateError('Please generate a mnemonic first.');
      return;
    }
    if (!termsAccepted) {
      setCreateError('You must agree to the terms.');
      return;
    }
    // frontend#438 review: without WebCrypto (an http page, not a secure context) the words cannot be
    // encrypted. Say so plainly instead of a retry message; nothing is stored in clear.
    if (!vaultSupported()) {
      setCreateError(VAULT_UNSUPPORTED_MESSAGE);
      return;
    }

    setCreating(true);
    try {
      // frontend#438: the recovery words alone are the wallet (empty BIP-39 passphrase, the shared cross-wallet
      // scheme). The password only encrypts this browser's copy of the words; it never enters the key.
      const { walletManager } = await import('../utils/walletUtils.ts');
      const info = await walletManager.createWalletFromMnemonic(mnemonic);
      const walletAddress = info.address;
      const { saveVault } = await import('../services/walletVault.ts');
      await saveVault(mnemonic, walletAddress, password);
      setSavedAddress(walletAddress);
      // The created wallet becomes the connected AND signed-in account (frontend#438 review P2):
      // connectWallet runs the ed25519 login and disconnects again if it fails.
      try {
        await connectWallet('custom', { walletData: info });
      } catch {
        setCreateError('Your wallet is saved in this browser, but signing in failed. Go back and unlock it to try again.');
        return;
      }

      console.info('[onboarding]', 'onboarding_wallet_created');
      completeStep(0, { walletAddress });
    } catch (err) {
      setCreateError('Failed to create wallet. Please try again.');
    } finally {
      setCreating(false);
    }
  }, [walletName, password, confirmPassword, mnemonic, termsAccepted, completeStep, connectWallet]);

  const handleUnlock = useCallback(async () => {
    setUnlockError('');
    setUnlocking(true);
    try {
      const { unlockVault } = await import('../services/walletVault.ts');
      let words: { mnemonic: string; address: string };
      try {
        words = await unlockVault(unlockPassword);
      } catch {
        setUnlockError('Wrong password.');
        return;
      }
      // The words must still derive the address the vault was saved for; a copy that does not is never used.
      const { walletManager } = await import('../utils/walletUtils.ts');
      let info;
      try {
        info = await walletManager.recoverWalletForAddress(words.mnemonic, words.address);
      } catch {
        words.mnemonic = '';
        setUnlockError('The copy in this browser does not match its address. Restore from your written words in the app.');
        return;
      }
      words.mnemonic = '';
      if (info.address.toLowerCase() !== words.address.toLowerCase()) {
        setUnlockError('The copy in this browser does not match its address. Restore from your written words in the app.');
        return;
      }
      try {
        await connectWallet('custom', { walletData: info });
      } catch {
        setUnlockError('Signing in failed. Please try again.');
        return;
      }
      setUnlockPassword('');
      completeStep(0, { walletAddress: info.address });
    } finally {
      setUnlocking(false);
    }
  }, [unlockPassword, connectWallet, completeStep]);

  const unlockCard = savedAddress ? (
    <WrfCard variant="outlined" headerTitle="Unlock the wallet saved in this browser">
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }} data-testid="onboarding-unlock-saved-wallet">
        <Typography variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>
          {savedAddress}
        </Typography>
        <WrfInput
          label="Password for this browser's copy"
          type="password"
          value={unlockPassword}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUnlockPassword(e.target.value)}
        />
        {unlockError && <WrfAlert severity="error">{unlockError}</WrfAlert>}
        <WrfButton variant="primary" onClick={handleUnlock} loading={unlocking} disabled={!unlockPassword}>
          Unlock
        </WrfButton>
      </Box>
    </WrfCard>
  ) : null;

  // --- Public build: no keys on the web (lead decision 2026-10-01; web key
  // custody is an owner question, frontend#437/#438). The wallet lives in the
  // phone app; this page never creates, imports or asks for a secret. ---
  if ((mode === 'social' || mode === 'select') && isPublicBuild()) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} data-testid="onboarding-public-wallet-setup">
        <Typography variant="h6" component="h2">Your wallet lives in the WRFCoin app</Typography>
        <Typography variant="body2" color="text.secondary">
          Create or restore your WRFCoin wallet in the WRFCoin phone app.
          {IS_MAINNET ? '' : ' The testnet is invite-only for now, and your invitation includes the app.'}
        </Typography>
        <WrfAlert severity="info">
          This site never creates a wallet and never asks for your recovery phrase. If a page
          asks you to type it in, do not.
        </WrfAlert>
        <WrfButton variant="primary" onClick={() => completeStep(0, { walletInApp: true })}>
          I have the app
        </WrfButton>
      </Box>
    );
  }

  // --- Social Mode (Default) ---
  if (mode === 'social' || mode === 'select') {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {unlockCard}
        <Typography variant="h6" component="h2">No wallet? No problem.</Typography>
        <Typography variant="body2" color="text.secondary">
          Sign in with your existing social account. A smart wallet is created instantly for you — no seed phrases needed.
        </Typography>
        <SocialLoginButton
          provider="google"
          onSuccess={(addr: string) => {
            localStorage.setItem(
              'wrfcoin_wallet',
              JSON.stringify({ address: addr, type: 'social-google', created: new Date().toISOString() }),
            );
            completeStep(0, { walletAddress: addr });
          }}
        />
        <SocialLoginButton
          provider="apple"
          onSuccess={(addr: string) => {
            localStorage.setItem(
              'wrfcoin_wallet',
              JSON.stringify({ address: addr, type: 'social-apple', created: new Date().toISOString() }),
            );
            completeStep(0, { walletAddress: addr });
          }}
        />

        <Box sx={{ mt: 2 }}>
          <WrfButton
            variant="ghost"
            onClick={() => setShowAdvanced(!showAdvanced)}
            endIcon={showAdvanced ? <ExpandLess /> : <ExpandMore />}
            fullWidth
            sx={{ justifyContent: 'space-between' }}
          >
              Advanced / Developer Options
          </WrfButton>
          
          <Collapse in={showAdvanced}>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 2, p: 2, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                   <WrfCard
                variant="outlined"
                headerTitle="Create New Wallet"
                sx={{ cursor: 'pointer', '&:hover': { borderColor: 'primary.main' } }}
                onClick={() => setMode('create')}
              >
                    <Typography variant="body2" color="text.secondary">
                      Generate a brand-new wallet with a secure mnemonic phrase.
                    </Typography>
                  </WrfCard>

                  <WrfCard variant="outlined" headerTitle="Connect Browser Wallet">
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                      Connect MetaMask or another browser wallet.
                    </Typography>
                    <WalletConnectWrapper completeStep={completeStep} />
                  </WrfCard>
              </Box>
          </Collapse>
        </Box>
      </Box>
    );
  }

  // --- Create Mode ---
  if (mode === 'create') {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <WrfButton variant="ghost" onClick={() => setMode('social')} sx={{ alignSelf: 'flex-start' }}>
          Back
        </WrfButton>
        <Typography variant="h6" component="h2">Create New Wallet</Typography>

        {createError && (
          <WrfAlert severity="error">{createError}</WrfAlert>
        )}

        <WrfInput
          label="Wallet Name"
          value={walletName}
          onChange={(e) => setWalletName(e.target.value)}
          placeholder="My WRFCoin Wallet"
        />
        <WrfInput
          label="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="At least 8 characters"
        />
        <WrfInput
          label="Confirm Password"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder="Re-enter your password"
        />
        <Typography variant="body2" color="text.secondary" data-testid="create-password-scope">
          This password only locks this browser&apos;s copy of your wallet. It is not part of your recovery
          phrase: the recovery words alone restore your wallet anywhere.
        </Typography>

        {!mnemonic ? (
          <>
            <RecoveryLength strength={strength} onChange={setStrength} disabled={creating} />
            <WrfButton variant="secondary" onClick={handleGenerateMnemonic}>
              Generate Mnemonic
            </WrfButton>
          </>
        ) : (
          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              Your Recovery Phrase
            </Typography>
            <MnemonicGrid mnemonic={mnemonic} />
            <WrfAlert severity="warning">
              Write down this phrase and store it safely. This is the only way to recover your wallet.
            </WrfAlert>
          </Box>
        )}

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <input
            type="checkbox"
            id="create-terms"
            checked={termsAccepted}
            onChange={(e) => setTermsAccepted(e.target.checked)}
          />
          <label htmlFor="create-terms" style={{ fontSize: '0.875rem' }}>
            I agree to the Terms of Service and Privacy Policy
          </label>
        </Box>

        <WrfButton
          variant="primary"
          onClick={handleCreateWallet}
          loading={creating}
          disabled={creating || !mnemonic}
        >
          Create Wallet
        </WrfButton>
      </Box>
    );
  }

  // Pasting an existing recovery phrase / private key was removed (security
  // audit 2026-08-17). `mode` is now only 'social' | 'select' | 'create',
  // all handled above; this return is unreachable and exists for exhaustiveness.
  return null;
}

/**
 * Wrapper around the existing WalletConnectButton that auto-advances on connect.
 */
function WalletConnectWrapper({
  completeStep,
}: {
  completeStep: (step: number, data: Record<string, unknown>) => void;
}) {
  // We import the component dynamically to avoid pulling in the full JSX
  // module at top-level. However since it's a small component, we can just
  // inline the button usage via the context.
  const { isConnected, account, openWalletSelector, isConnecting } = useWallet();

  const [advanced, setAdvanced] = useState(false);

  useEffect(() => {
    if (isConnected && account && !advanced) {
      setAdvanced(true);
      console.info('[onboarding]', 'onboarding_wallet_connected');
      completeStep(0, { walletAddress: account });
    }
  }, [isConnected, account, advanced, completeStep]);

  return (
    <WrfButton
      variant="outline"
      onClick={openWalletSelector}
      loading={isConnecting}
      disabled={isConnecting}
    >
      {isConnecting ? 'Connecting...' : 'Connect Browser Wallet'}
    </WrfButton>
  );
}

// ---------------------------------------------------------------------------
// Step 1: Fund Wallet
// ---------------------------------------------------------------------------

interface FundWalletStepProps {
  walletAddress: string | null;
  completeStep: (step: number, data: Record<string, unknown>) => void;
}

/** Gateway statuses that arrive without a backend code: the claim may still have gone through. */
const UNCONFIRMED_GATEWAY_STATUSES = new Set([502, 504, 524]);

function FundWalletStep({ walletAddress, completeStep }: FundWalletStepProps) {
  const [challengeId, setChallengeId] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [fetchingChallenge, setFetchingChallenge] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState<{ txHash: string; amount: string } | null>(null);

  const fetchChallenge = useCallback(async (preserveError = false) => {
    setFetchingChallenge(true);
    if (!preserveError) setError('');
    setChallengeId(''); setQuestion(''); setAnswer('');
    try {
      const res = await fetch('/api/onboarding/faucet/challenge', { method: 'POST' });
      if (!res.ok) throw new Error('Failed to fetch challenge');
      const data = await res.json();
      if (typeof data?.challengeId !== 'string' || !data.challengeId.trim() || typeof data?.question !== 'string' || !data.question.trim()) throw new Error('Invalid challenge');
      setChallengeId(data.challengeId);
      setQuestion(data.question);
    } catch {
      setError('Failed to load challenge. Please try again.');
    } finally {
      setFetchingChallenge(false);
    }
  }, []);

  const faucetOpen = isFaucetOpen();

  // Fetch challenge on mount (only when there is a faucet to claim from)
  useEffect(() => {
    if (faucetOpen) void fetchChallenge();
  }, [faucetOpen, fetchChallenge]);

  const handleClaim = useCallback(async () => {
    if (!walletAddress || !challengeId || !answer.trim() || loading || fetchingChallenge || pending) return;
    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/onboarding/faucet/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ walletAddress, challengeId, answer }),
      });

      // A proxy error page is not JSON; treat it as "no body" rather than a thrown claim.
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        // Every claim consumes its question, even on a wrong answer or a cooldown refusal.
        setChallengeId(''); setQuestion(''); setAnswer('');
        const code = data?.error?.code;
        // Unknown outcome: the backend said so, or a gateway timed out without a code. Never offer a re-claim.
        if (['CLAIM_PENDING', 'FAUCET_UNCONFIRMED'].includes(code) || (!code && UNCONFIRMED_GATEWAY_STATUSES.has(res.status))) {
          setPending(true);
          return;
        }
        // Handle 429 and other errors
        setError(data?.error?.message || data?.message || 'Failed to claim tokens');
        if (code === 'CAPTCHA_FAILED') await fetchChallenge(true);
        return;
      }

      if (typeof data?.txHash !== 'string' || !data.txHash || typeof data?.amount !== 'string') throw new Error('Unconfirmed response');
      setSuccess({ txHash: data.txHash, amount: data.amount });
    } catch {
      // No answer (network or timeout) or an unusable success body: the faucet may have paid. Same pending outcome.
      setChallengeId(''); setQuestion(''); setAnswer('');
      setPending(true);
    } finally {
      setLoading(false);
    }
  }, [walletAddress, challengeId, answer, loading, fetchingChallenge, pending, fetchChallenge]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Typography variant="h6" component="h2">Fund Your Wallet</Typography>
      <WrfAlert severity="warning" title="Testnet faucet">
        {FAUCET_DISCLAIMER}
      </WrfAlert>

      {/* Wallet address display (none in the public build: the wallet is in the app) */}
      {(walletAddress || !isPublicBuild()) && (
        <Box>
        <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
          Your Wallet Address
        </Typography>
        <Box
            sx={{
              p: 1.5,
              borderRadius: 1,
              bgcolor: 'action.hover',
              fontFamily: 'monospace',
              fontSize: '0.8125rem',
              wordBreak: 'break-all',
            }}
          >
          {walletAddress || 'No wallet address'}
        </Box>
      </Box>
      )}

      {error && !pending && <WrfAlert severity="error">{error}</WrfAlert>}

      {!faucetOpen ? (
        <Box data-testid="faucet-unfunded" sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <WrfAlert severity="info" title="The faucet is not funded yet">
            The testnet faucet has no WRF to give out yet. An opening block is not yet available. You can finish setting up now; your wallet works
            without test tokens.
          </WrfAlert>
          <WrfButton
            variant="primary"
            onClick={() => completeStep(1, { faucetUnavailable: true })}
          >
            Continue without test tokens
          </WrfButton>
        </Box>
      ) : pending ? (
        <Box data-testid="faucet-pending" sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <WrfAlert severity="info" title="Claim awaiting confirmation">
            Could not confirm the claim. The faucet may already have sent it, so don't request it again. <a href="/wallet">Check your wallet</a> for the balance, or ask testnet support to check the claim.
          </WrfAlert>
          <WrfButton variant="primary" onClick={() => completeStep(1, { faucetPending: true })}>
            Continue
          </WrfButton>
        </Box>
      ) : success ? (
        <>
          <WrfAlert severity="success" title="Tokens Claimed!">
            <Typography variant="body2">
              Transaction: <code>{success.txHash.slice(0, 18)}...</code>
            </Typography>
            <Typography variant="body2">Amount: {success.amount} WRF</Typography>
          </WrfAlert>
          <WrfButton
            variant="primary"
            onClick={() => {
              console.info('[onboarding]', 'onboarding_faucet_claimed');
              completeStep(1, { txHash: success.txHash });
            }}
          >
            Continue
          </WrfButton>
        </>
      ) : (
        <>
          {fetchingChallenge ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
              <CircularProgress size={24} />
            </Box>
          ) : question ? (
            <>
              <WrfAlert severity="info" title="Verification Challenge">
                {question}
              </WrfAlert>
              <WrfInput
                label="Your Answer"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Enter the answer"
              />
              <WrfButton
                variant="primary"
                onClick={handleClaim}
                loading={loading}
                disabled={loading || fetchingChallenge || !walletAddress || !challengeId || !answer.trim()}
              >
                Claim Tokens
              </WrfButton>
            </>
          ) : (
            <WrfButton variant="outline" onClick={() => void fetchChallenge()} disabled={loading || fetchingChallenge}>
              Retry Loading Challenge
            </WrfButton>
          )}
        </>
      )}
    </Box>
  );
}

// ---------------------------------------------------------------------------
// Step 2: Hardware Wallet (Optional)
// ---------------------------------------------------------------------------

interface HardwareWalletStepProps {
  completeStep: (step: number, data: Record<string, unknown>) => void;
  skipStep: (step: number) => void;
}

function HardwareWalletStep({ completeStep, skipStep }: HardwareWalletStepProps) {
  const supportsWebUSB = typeof navigator !== 'undefined' && 'usb' in navigator;

  const handleSkip = useCallback(() => {
    console.info('[onboarding]', 'onboarding_hardware_skipped');
    skipStep(onboardingStepIndex('hardware'));
  }, [skipStep]);

  const handleConnected = useCallback(() => {
    console.info('[onboarding]', 'onboarding_hardware_connected');
    completeStep(onboardingStepIndex('hardware'), { hardwareConnected: true });
  }, [completeStep]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="h6" component="h2">Hardware Wallet (Optional)</Typography>
        <WrfButton variant="outline" onClick={handleSkip}>
          Skip This Step
        </WrfButton>
      </Box>

      {isPublicBuild() ? (
        <WrfAlert severity="info" data-testid="hardware-unsupported">
          Hardware wallets are not supported on {IS_MAINNET ? NETWORK_NAME : 'the WRFCoin testnet'} yet. You can skip this step.
        </WrfAlert>
      ) : !supportsWebUSB ? (
        <WrfAlert severity="info">
          Hardware wallet connection requires Chrome or Edge. You can skip this step.
        </WrfAlert>
      ) : (
        <Suspense
          fallback={
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
              <CircularProgress />
            </Box>
          }
        >
          <HardwareWalletIntegration />
        </Suspense>
      )}
    </Box>
  );
}

// ---------------------------------------------------------------------------
// Step 3: Complete
// ---------------------------------------------------------------------------

interface CompleteStepProps {
  completedSteps: Record<number, Record<string, unknown>>;
  completeStep: (step: number, data: Record<string, unknown>) => void;
}

function CompleteStep({ completedSteps, completeStep }: CompleteStepProps) {
  const navigate = useNavigate();

  // Mark onboarding complete on mount
  useEffect(() => {
    console.info('[onboarding]', 'onboarding_completed');
    completeStep(onboardingStepIndex('complete'), {});
    // Only run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Build summary
  const walletMethod = (() => {
    const step0 = completedSteps[0];
    if (!step0) return 'Unknown';
    if (step0.walletInApp) return 'In the WRFCoin app';
    if (step0.walletAddress && typeof step0.walletAddress === 'string') {
      // Try to determine from localStorage
      try {
        const stored = localStorage.getItem('wrfcoin_wallet');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed.type === 'created') return 'Created';
          if (parsed.type?.startsWith('imported')) return 'Imported';
        }
      } catch {
        // ignore
      }
      return 'Connected';
    }
    return 'Unknown';
  })();

  // Undefined on mainnet, which has no Fund step.
  const fund = completedSteps[onboardingStepIndex('fund')];
  const tokensClaimed = !!fund?.txHash;
  const faucetUnavailable = !!fund?.faucetUnavailable;
  const faucetPending = !!fund?.faucetPending;
  const hardware = completedSteps[onboardingStepIndex('hardware')];
  const hardwareSkipped = !!hardware?.skipped;
  const hardwareConnected = !!hardware?.hardwareConnected;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3, textAlign: 'center' }}>
      <Typography variant="h4" component="h2" sx={{ fontWeight: 700 }}>
        You're All Set!
      </Typography>

      <WrfCard variant="filled">
        <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
          Setup Summary
        </Typography>
        <Box component="ul" sx={{ textAlign: 'left', m: 0, pl: 3 }}>
          <li>
            <Typography variant="body2">
              Wallet: {walletMethod}
            </Typography>
          </li>
          <li>
            <Typography variant="body2">
              {IS_MAINNET
                ? 'Balance: a new mainnet wallet starts at zero'
                : `Tokens: ${tokensClaimed ? 'Claimed' : faucetPending ? 'Claim awaiting confirmation (check your wallet)' : faucetUnavailable ? 'Faucet not funded yet' : 'Skipped'}`}
            </Typography>
          </li>
          <li>
            <Typography variant="body2">
              Hardware Wallet:{' '}
              {hardwareConnected ? 'Connected' : hardwareSkipped ? 'Skipped' : 'Not configured'}
            </Typography>
          </li>
        </Box>
      </WrfCard>

      <Typography variant="h6" component="h3" sx={{ mt: 1 }}>
        What would you like to do next?
      </Typography>

      {IS_MAINNET && FEATURES.chainProtections && (
        <WrfAlert severity="info" title="Extra protection for sends">
          Keep your recovery words. If the network offers Account protection, you can add a physical
          security key to this wallet. Check the requirements and recovery delay before turning it on.
          <WrfButton variant="outline" onClick={() => navigate('/wallet')}>Review security key options</WrfButton>
        </WrfAlert>
      )}
      {isPublicBuild() ? (
        <Box
          data-testid="onboarding-public-next-steps"
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' },
            gap: 2,
          }}
        >
          <WrfCard variant="outlined">
            <Typography variant="subtitle2" gutterBottom>
              Explore the network
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Browse blocks and stations.
            </Typography>
            <WrfButton variant="primary" onClick={() => navigate('/explore')} fullWidth>
              Explore
            </WrfButton>
          </WrfCard>
          <WrfCard variant="outlined">
            <Typography variant="subtitle2" gutterBottom>
              Station map
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              See where stations report from, at 0.1 degree.
            </Typography>
            <WrfButton variant="outline" onClick={() => navigate('/map')} fullWidth>
              Open the map
            </WrfButton>
          </WrfCard>
        </Box>
      ) : (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' },
            gap: 2,
          }}
        >
        <WrfCard variant="outlined">
          <Typography variant="subtitle2" gutterBottom>
            Explore Dashboard
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            View your portfolio, weather data, and network activity.
          </Typography>
          <WrfButton variant="primary" onClick={() => navigate('/')} fullWidth>
            Explore Dashboard
          </WrfButton>
        </WrfCard>

        <WrfCard variant="outlined">
          <Typography variant="subtitle2" gutterBottom>
            Connect Weather Sensor
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {IS_MAINNET ? 'Register your station and contribute weather data.' : 'Start earning rewards by contributing weather data.'}
          </Typography>
          <WrfButton variant="outline" onClick={() => navigate(STATION_SETUP_PATH)} fullWidth>
            Connect Weather Sensor
          </WrfButton>
        </WrfCard>

        <WrfCard variant="outlined">
          <Typography variant="subtitle2" gutterBottom>
            Browse Marketplace
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Explore computational NFTs and weather data assets.
          </Typography>
          <WrfButton variant="outline" onClick={() => navigate('/nft/marketplace')} fullWidth>
            Browse Marketplace
          </WrfButton>
        </WrfCard>
      </Box>
      )}
    </Box>
  );
}

// ---------------------------------------------------------------------------
// Main OnboardingPage component
// ---------------------------------------------------------------------------

export default function OnboardingPage() {
  const {
    currentStep,
    completedSteps,
    walletAddress,
    steps,
    completeStep,
    skipStep,
    reset,
  } = useOnboardingState();

  const { isConnected, account, chainId } = useWallet();
  const [webWalletReady, setWebWalletReady] = useState(false);
  const navigate = useNavigate();
  // A page that sent the visitor here to unlock the phrase wallet (e.g. connecting a station) gets them back after.
  const returnTo = unlockReturnPath(useLocation()?.state);
  // The phrase wallet is Advanced when the passkey wallet is served; open at once if this browser holds one.
  // Forecasts can only be signed by the phrase wallet, so a visitor sent here from /forecast/new sees it open.
  const forForecast = returnTo === '/forecast/new';
  const [phraseOpen, setPhraseOpen] = useState(() => !FEATURES.passkeyWallet || forForecast || Boolean(readSavedVaultAddress() || readUnreadableVault()));
  // A damaged saved wallet: the visitor decides about it first, so nothing here offers to create another one yet.
  const [damagedWallet] = useState(() => readUnreadableVault() !== null);
  const walletStep = (isPublicBuild() && !webWalletReady) || currentStep === 0;

  // --- Auto-advance: if wallet already connected on mount, skip step 0 ---
  const [autoAdvanced, setAutoAdvanced] = useState(false);

  useEffect(() => {
    if (!isPublicBuild() && isConnected && account && currentStep === 0 && !autoAdvanced && !completedSteps[0]) {
      setAutoAdvanced(true);
      console.info('[onboarding]', 'onboarding_started');
      console.info('[onboarding]', 'onboarding_wallet_connected');
      completeStep(0, { walletAddress: account });
    }
  }, [isConnected, account, currentStep, autoAdvanced, completedSteps, completeStep]);

  // Log onboarding_started on first render of step 0
  useEffect(() => {
    if (currentStep === 0 && !completedSteps[0]) {
      console.info('[onboarding]', 'onboarding_started');
    }
    // Only on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Network mismatch guardrail ---
  // Compared with the build's chain id (777 on testnet); no configured id, no
  // warning, rather than a guess.
  const showNetworkWarning =
    isConnected &&
    chainId != null &&
    WRFCOIN_CHAIN_ID != null &&
    String(chainId) !== WRFCOIN_CHAIN_ID;

  // --- Render step content ---
  function renderStepContent() {
    // Saved onboarding progress is not proof that this session owns the key.
    // Stay here until backup/unlock and signed login have both succeeded.
    if (isPublicBuild() && !webWalletReady) {
      return <WebWalletSetup onComplete={address => {
        if (currentStep === 0) completeStep(0, { walletAddress: address });
        else if (walletAddress !== address) {
          reset();
          completeStep(0, { walletAddress: address });
        }
        setWebWalletReady(true);
        // Client-side, so the unlocked wallet's signing identity stays in memory.
        if (returnTo) navigate(returnTo);
      }} />;
    }
    switch (ONBOARDING_STEPS[currentStep]?.key) {
    case 'wallet':
      return <WalletSetupStep completeStep={completeStep} />;
    case 'fund':
      return <FundWalletStep walletAddress={walletAddress} completeStep={completeStep} />;
    case 'hardware':
      return <HardwareWalletStep completeStep={completeStep} skipStep={skipStep} />;
    case 'complete':
      return <CompleteStep completedSteps={completedSteps} completeStep={completeStep} />;
    default:
      return null;
    }
  }

  return (
    <Box sx={{ maxWidth: 800, mx: 'auto', py: 4, px: 2 }}>
      <Typography variant="h4" component="h1" sx={{ fontWeight: 700, mb: 1, textAlign: 'center' }}>
        Welcome to WRFCoin
      </Typography>
      <Typography variant="body1" color="text.secondary" sx={{ mb: 4, textAlign: 'center' }}>
        {IS_MAINNET
          ? `Set up your wallet for ${NETWORK_NAME}. This is not the testnet: a new wallet here starts at zero.`
          : 'Let\'s get your testnet wallet set up. Testnet WRF has no monetary value.'}
      </Typography>

      {/* Network mismatch warning */}
      {showNetworkWarning && (
        <WrfAlert severity="warning" sx={{ mb: 3 }}>
          You're connected to an unexpected network. Some features may not work correctly.
        </WrfAlert>
      )}

      {/* Stepper */}
      <Stepper activeStep={isPublicBuild() && !webWalletReady ? 0 : currentStep} alternativeLabel sx={{ mb: 4 }}>
        {steps.map((step, index) => (
          <Step key={step.key} completed={!!completedSteps[index]}>
            <StepLabel
              optional={
                'optional' in step && step.optional ? (
                  <Typography variant="caption">Optional</Typography>
                ) : undefined
              }
            >
              {step.label}
            </StepLabel>
          </Step>
        ))}
      </Stepper>

      {/* Before a wallet exists: the passkey wallet first (owner 2026-11-01), then the faucet's terms
          (or, on mainnet, what is different there). */}
      {walletStep && forForecast && (
        <WrfAlert severity="info" sx={{ mb: 3 }} data-testid="onboarding-forecast-needs-phrase">{FORECAST_NEEDS_PHRASE}</WrfAlert>
      )}

      {walletStep && (
        <>
          {forForecast || IS_MAINNET || (damagedWallet && !loadStoredPasskey()) ? null : <PasskeyWalletPrimary />}
          {IS_MAINNET ? <MainnetFactsNotice /> : <FaucetTermsNotice />}
        </>
      )}

      {/* Step content. With the passkey wallet on, the phrase wallet is the Advanced path; it starts open
          only when this browser already holds one (so its owner can unlock it without hunting). */}
      {walletStep && FEATURES.passkeyWallet && !IS_MAINNET ? (
        <Box sx={{ mt: 2 }} data-testid="onboarding-phrase-advanced">
          <WrfButton
            variant="ghost"
            onClick={() => setPhraseOpen(open => !open)}
            endIcon={phraseOpen ? <ExpandLess /> : <ExpandMore />}
            fullWidth
            sx={{ justifyContent: 'space-between' }}
            aria-expanded={phraseOpen}
            data-testid="onboarding-phrase-toggle"
          >
            {PHRASE_ADVANCED_LABEL}
          </WrfButton>
          <Collapse in={phraseOpen}>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1, mb: 2 }}>{PHRASE_ADVANCED_HINT}</Typography>
            {phraseOpen && renderStepContent()}
          </Collapse>
        </Box>
      ) : (
        <Box sx={{ mt: 2 }}>{renderStepContent()}</Box>
      )}
    </Box>
  );
}
