import RecoveryLength, { type PhraseStrength } from '../components/wallet/RecoveryLength';
/**
 * ConnectStationPage — self-service weather-station registration.
 *
 * A four-step wizard that takes a new user from zero to an on-chain,
 * registered weather station:
 *   1. Wallet  — create a new non-custodial first-party wallet (forced seed
 *      backup + verification) and log in with its ed25519 key (frontend#373 /
 *      backend#1208). The JWT sub, and therefore the station owner, is the
 *      wallet's lowercase core4 chain address.
 *   2. Fund    — optionally claim faucet WRF so the wallet can transact (testnet only; mainnet has no faucet).
 *   3. Station — verify Ambient API/app keys and capture station metadata.
 *   4. Confirm — register the station (wallet JWT) and report only that fact.
 *
 * Security notes:
 *   - The mnemonic and private key live ONLY in component state for the
 *     session. We never auto-persist them to localStorage unencrypted.
 *   - We never console.log mnemonics, private keys, signatures, or API keys.
 *   - The Ambient credentials are stored encrypted server-side; the UI says so.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getAuthToken, subscribeAuthToken } from '../services/authTokenStore';
import { readJwtSubject } from '../services/walletJwtSubject';
import { useNavigate } from 'react-router';
// No ethers signer: a new station wallet is the canonical first-party
// ed25519/SLIP-0010 account (core4#3234), the same scheme the wallet page uses.
// The mnemonic comes from the shared BIP-39 generator; the key is derived with
// firstPartyKeys.deriveAccount and only ever signs a validated login challenge.
// (Pasting an existing secret was removed — security audit 2026-08-17.)
import { walletManager } from '../utils/walletUtils';
import {
  bytesToHex,
  deriveAccount,
  type FirstPartyAccount,
} from '../services/walletCrypto/firstPartyKeys';
import { ed25519LoginSigner } from '../services/walletCrypto/firstPartyLoginSigner';
import { signStationOwnership } from '../services/walletCrypto/stationOwnership';
import {
  StationChainRegistrationNotice,
  type StationOwnershipSigner,
} from '../components/Weather/StationChainRegistration';
import {
  Box,
  Stepper,
  Step,
  StepLabel,
  Typography,
  CircularProgress,
  Chip,
} from '@mui/material';
import { WrfButton, WrfCard, WrfInput, WrfAlert } from '../components/DesignSystem';
import {
  FAUCET_DISCLAIMER,
  stationRegistrationService,
  type DetectedDevice,
  type StationRewardProgress,
} from '../services/apiClient';
import { STATION_NAME_PUBLIC_NOTICE } from '../config/stationNamePublicNotice';
import { coarsenCoordinate } from '../utils/geo';
import { isMacTakenError, StationRegisterAttempt, StationUnclearError } from '../services/stationRegisterAttempt';
import StationFoundNotice from '../components/station/StationFoundNotice';
import FEATURES from '../config/features';
import { useOwnedFirstPartyAddress } from '../hooks/useOwnedFirstPartyAddress';
import { loadStoredPasskey } from '../services/walletCrypto/passkeySend';
import { passkeyRecordAddress } from '../services/walletCrypto/passkey';
import { readVault } from '../services/walletVault';
import { UNLOCK_RETURN_STATE } from './unlockReturn';
import { darkDisabledButton, lightDisabledButton } from '../theme';
import { IS_MAINNET, WRFCOIN_NETWORK_ID, faucetOpenFrom } from '../config/network';
import { WALLET_SETUP_PATH } from '../config/setupPaths';

/**
 * The public build (W28, owner ruling 2026-10-02 #14): a station joins with the visitor's ONE wallet, the one
 * set up, imported or unlocked in wallet setup. This page never creates a second, unsaved wallet there.
 */
function isPublicBuild(): boolean {
  return Boolean(FEATURES.publicReadonly) && !FEATURES.fullStudio;
}

// Owner ruling 2026-10-01 (W20, frontend#437): a web registration sends the
// station's position at 0.1 degree (~11 km), like the phones. The exact
// position never leaves this browser: every value that enters the form is
// shown and sent rounded, and the service rounds again before sending.
export const STATION_LOCATION_ROUNDING_NOTICE =
  'Your station\'s location is rounded to 0.1° (about 11 km) before it is sent. The exact position never leaves this browser.';
function toRegistrationCoordinate(value: number): string {
  return Number.isFinite(value) ? coarsenCoordinate(value).toFixed(1) : '';
}

const STEPS = ['Wallet', 'Fund', 'Station', 'Confirm'] as const;
const FUND_STEP = 1;
const STATION_STEP = 2;
/** The steps of this build, as indexes into STEPS. Mainnet has no faucet, so it has no Fund step or label. */
const VISIBLE_STEPS = STEPS.map((_, i) => i).filter(i => !(IS_MAINNET && i === FUND_STEP));

// ---------------------------------------------------------------------------
// Shared session wallet shape (never leaves memory)
// ---------------------------------------------------------------------------

interface SessionWallet {
  /**
   * Lowercase core4 chain address (0x + SHA3-256(pubkey)[..20]). This is the
   * ed25519 login's JWT sub, so it is also the backend station owner and the
   * faucet recipient.
   */
  address: string;
  /** 32-byte ed25519 public key, hex. */
  publicKeyHex: string;
  /** First-party ed25519 account; its key signs login challenges only. */
  account: FirstPartyAccount;
  /** BIP-39 mnemonic, present only for freshly created wallets. */
  mnemonic?: string;
  imported: boolean;
}

/** Create a fresh first-party ed25519 session wallet from a new mnemonic. */
export async function createFirstPartySessionWallet(strength: PhraseStrength = 256): Promise<SessionWallet> {
  const phrase = await walletManager.generateNewMnemonic(strength);
  if (!phrase) {
    throw new Error('Mnemonic generation failed.');
  }
  const account = deriveAccount(phrase);
  return {
    address: account.address.toLowerCase(),
    publicKeyHex: bytesToHex(account.publicKey),
    account,
    mnemonic: phrase,
    imported: false,
  };
}

// ---------------------------------------------------------------------------
// Step 1 — Wallet
// ---------------------------------------------------------------------------

// 'connect' (paste an existing recovery phrase / private key) was removed —
// security audit 2026-08-17. A station owner sets up a fresh in-browser wallet;
// reusing an existing wallet will return via external browser-wallet signing.
type WalletMode = 'choose' | 'create';

interface WalletStepProps {
  /**
   * Called with the authenticated wallet's lowercase chain address and, for a brand-new wallet, a
   * station ownership signer. A brand-new wallet is not saved in this browser, and its station id is
   * only known after registration, so the wallet must still be able to sign once then. The signer is a
   * closure that can produce ONE kind of signature (a station ownership proof for this wallet's own
   * address, see walletCrypto/stationOwnership) and a `release` that drops the key; it is released as
   * soon as the proof is accepted, and when the page unmounts. The FirstPartyAccount itself (raw `sign`)
   * and the mnemonic are never handed to the page root, later wizard steps, or any shared
   * context/provider.
   */
  onAuthenticated: (address: string, kind?: OwnerKind, ownershipSigner?: StationOwnershipSigner) => void;
}

/** Under the 12-word card when a passkey card is offered too: why this is the one to pick for earning now. */
export const PHRASE_OWNER_EARNS = IS_MAINNET
  ? 'Recommended: a station owned by your phrase wallet can be registered on chain. The Mainnet page lists which activities currently earn WRF.'
  : 'Recommended: once it is registered on chain, a station owned by your phrase wallet is eligible for rewards. Rewards depend on verified readings.';

/** Which wallet owns the station: the 12-word (ed25519) wallet, or a passkey wallet (Phase 1, not earning yet). */
export type OwnerKind = 'phrase' | 'passkey';

/** Shown wherever a passkey wallet owns the station: it is connected now and earns once the chain accepts it. */
export function PasskeyNotEarningYet() {
  return (
    <WrfAlert severity="info" title="Not earning yet" data-testid="connect-station-passkey-not-earning">
      <Typography variant="body2">
        {IS_MAINNET
          ? 'Your passkey wallet owns this station, and its weather data is collected. It can\'t earn rewards: the chain doesn\'t accept passkey owners yet.'
          : 'Your passkey wallet owns this station, and its weather data is collected. It doesn\'t earn rewards yet: rewards start once the chain accepts passkey owners. You don\'t need to do anything when that happens.'}
      </Typography>
    </WrfAlert>
  );
}

function MnemonicGrid({ mnemonic }: { mnemonic: string }) {
  const words = mnemonic.split(/\s+/);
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
          key={`${i}-${word}`}
          sx={{
            py: 1,
            px: 1.5,
            bgcolor: 'action.hover',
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

function WalletStep({ onAuthenticated }: WalletStepProps) {
  const [mode, setMode] = useState<WalletMode>('choose');
  const navigate = useNavigate();
  // The visitor's own signed-in first-party wallet. Its login already set the session token that the
  // registration and reward-progress calls use, so it needs no second login here.
  const ownedAddress = useOwnedFirstPartyAddress();
  const publicBuild = isPublicBuild();
  // A passkey wallet saved in this browser (public material only). With FEATURES.passkeyStationOwner it can
  // sign in and own the station (owner decision 2026-11-09, Phase 1; it earns once core4 accepts passkey
  // owners). Without the flag, such a visitor is told to make a phrase wallet instead.
  const storedPasskey = useMemo(() => loadStoredPasskey(), []);
  const hasPasskeyWallet = storedPasskey !== null;
  const passkeyOwner = FEATURES.passkeyStationOwner ? storedPasskey : null;
  const passkeyOwnerAddress = useMemo(
    () => (passkeyOwner ? passkeyRecordAddress(passkeyOwner).toLowerCase() : null),
    [passkeyOwner],
  );
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyError, setPasskeyError] = useState('');
  // A phrase wallet saved in this browser but not unlocked (its public address only). With both kinds saved,
  // the station always joins with this one, so the page offers to unlock it rather than to make another.
  const savedPhraseAddress = useMemo(() => readVault()?.address.toLowerCase() ?? null, []);

  // --- Create state ---
  const [createWallet, setCreateWallet] = useState<SessionWallet | null>(null);
  const [backupConfirmed, setBackupConfirmed] = useState(false);
  // Indices of the words the user must re-enter to prove they backed up.
  const [verifyIndices, setVerifyIndices] = useState<number[]>([]);
  const [verifyInputs, setVerifyInputs] = useState<Record<number, string>>({});
  const [createError, setCreateError] = useState('');
  const [strength, setStrength] = useState<PhraseStrength>(256);
  const [creating, setCreating] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);


  const generateWallet = useCallback(async () => {
    setCreateError('');
    setCreating(true);
    try {
      // Client-side, non-custodial generation: BIP-39 mnemonic, then the
      // first-party ed25519/SLIP-0010 account derived from it.
      const created = await createFirstPartySessionWallet(strength);
      const phrase = created.mnemonic ?? '';
      setCreateWallet(created);
      // Pick three distinct word positions for the backup challenge.
      const total = phrase.split(/\s+/).length;
      const picks = new Set<number>();
      while (picks.size < 3 && picks.size < total) {
        picks.add(Math.floor(Math.random() * total));
      }
      setVerifyIndices(Array.from(picks).sort((a, b) => a - b));
      setVerifyInputs({});
      setBackupConfirmed(false);
    } catch {
      setCreateError('Could not generate a wallet. Please try again.');
    } finally {
      setCreating(false);
    }
  }, [strength]);

  const verificationPassed = useMemo(() => {
    if (!createWallet?.mnemonic) return false;
    const words = createWallet.mnemonic.split(/\s+/);
    return verifyIndices.every(
      (idx) => (verifyInputs[idx] || '').trim().toLowerCase() === words[idx],
    );
  }, [createWallet, verifyIndices, verifyInputs]);

  const finishCreate = useCallback(async () => {
    if (!createWallet) return;
    if (!backupConfirmed) {
      setCreateError('Please confirm you have safely backed up your recovery phrase.');
      return;
    }
    if (!verificationPassed) {
      setCreateError('The verification words do not match your recovery phrase.');
      return;
    }
    setCreateError('');
    setLoggingIn(true);
    try {
      // ed25519 login (frontend#373 / backend#1208): the backend binds the
      // JWT sub to this lowercase chain address, which then becomes the
      // station owner on POST /weather/stations.
      await stationRegistrationService.loginWithEd25519(
        createWallet.address,
        createWallet.publicKeyHex,
        ed25519LoginSigner(createWallet.account),
      );
      const account = createWallet.account;
      const ownershipSigner: StationOwnershipSigner = {
        sign: (stationId, chain) => signStationOwnership(account, stationId, chain),
        release: () => account.destroy?.(),
      };
      onAuthenticated(createWallet.address, 'phrase', ownershipSigner);
    } catch {
      setCreateError('Wallet login failed. Please try again.');
    } finally {
      setLoggingIn(false);
    }
  }, [createWallet, backupConfirmed, verificationPassed, onAuthenticated]);

  const signInWithPasskey = useCallback(async () => {
    if (!passkeyOwner) return;
    setPasskeyError('');
    setPasskeyBusy(true);
    try {
      // One passkey prompt: the backend binds the JWT sub to the passkey address, which becomes the
      // station owner on POST /weather/stations.
      const result = await stationRegistrationService.loginWithPasskey(passkeyOwner);
      onAuthenticated(result.address, 'passkey');
    } catch {
      setPasskeyError('Passkey sign-in did not finish. Please try again.');
    } finally {
      setPasskeyBusy(false);
    }
  }, [passkeyOwner, onAuthenticated]);

  const passkeyCard = passkeyOwner && passkeyOwnerAddress ? (
    <WrfCard variant="outlined" headerTitle="Use your passkey wallet" data-testid="connect-station-passkey-owner">
      <Typography variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all', mb: 1 }}>
        {passkeyOwnerAddress}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        The station stays with this wallet for good. {IS_MAINNET
          ? 'It is connected right away but can\'t earn: the chain doesn\'t accept passkey owners yet.'
          : 'It is connected right away but is not earning yet: rewards start once the chain accepts passkey owners.'}
      </Typography>
      {passkeyError && <WrfAlert severity="error" sx={{ mb: 1.5 }}>{passkeyError}</WrfAlert>}
      <WrfButton variant="primary" onClick={signInWithPasskey} loading={passkeyBusy} disabled={passkeyBusy}>
        Use passkey wallet
      </WrfButton>
    </WrfCard>
  ) : null;
  // A passkey that can own a station makes the "phrase wallet only" notices below wrong, so they hide.
  const showPhraseOnlyNotice = hasPasskeyWallet && !passkeyCard;
  // With both kinds in this browser, the phrase wallet (signed in or saved) comes first: a station it owns earns
  // now, while a passkey-owned one is connected for good but not earning yet. The passkey card follows it.
  const phraseFirst = Boolean(passkeyCard && (ownedAddress || savedPhraseAddress));

  if (mode === 'choose' && (ownedAddress || publicBuild)) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} data-testid="connect-station-own-wallet">
        <Typography variant="h6" component="h2">Your wallet</Typography>
        <Typography variant="body2" color="text.secondary">
          Your wallet is the station owner and receives any rewards that are later recorded.
        </Typography>
        {!phraseFirst && passkeyCard}
        {ownedAddress ? (
          <WrfCard
            variant="outlined"
            headerTitle={passkeyCard ? 'Use your phrase wallet' : 'Use your signed-in wallet'}
            data-testid="connect-station-phrase-owner"
          >
            <Typography variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all', mb: 1.5 }}>
              {ownedAddress}
            </Typography>
            {passkeyCard && (
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }} data-testid="connect-station-phrase-earns">
                {PHRASE_OWNER_EARNS}
              </Typography>
            )}
            <WrfButton variant="primary" onClick={() => onAuthenticated(ownedAddress)}>
              Use this wallet
            </WrfButton>
            {showPhraseOnlyNotice && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }} data-testid="connect-station-phrase-not-passkey">
                This is your phrase wallet. Your passkey wallet can't own a weather station yet, so the station and
                its rewards stay with this one.
              </Typography>
            )}
          </WrfCard>
        ) : savedPhraseAddress ? (
          <WrfCard variant="outlined" headerTitle="Unlock your phrase wallet" data-testid="connect-station-phrase-unlock">
            <Typography variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all', mb: 1 }}>
              {savedPhraseAddress}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              {showPhraseOnlyNotice
                ? 'Stations join with your phrase wallet, not your passkey wallet. Unlock it with the password you set in this browser, then you come back here.'
                : 'Unlock it with the password you set in this browser, then you come back here.'}
            </Typography>
            <WrfButton variant="primary" onClick={() => navigate(WALLET_SETUP_PATH, { state: UNLOCK_RETURN_STATE.connectStation })}>
              Unlock phrase wallet
            </WrfButton>
          </WrfCard>
        ) : passkeyCard ? null : hasPasskeyWallet ? (
          <WrfAlert severity="info" title="Stations need a phrase wallet">
            <Typography variant="body2" sx={{ mb: 1.5 }}>
              Your passkey wallet can't own a weather station yet. Create a phrase wallet in wallet setup (write
              the words down), then come back here. Station rewards go to that wallet, and you can send them to
              your passkey wallet any time.
            </Typography>
            <WrfButton variant="primary" onClick={() => navigate(WALLET_SETUP_PATH)}>
              Open wallet setup
            </WrfButton>
          </WrfAlert>
        ) : (
          <WrfAlert severity="info" title="Set up or unlock your wallet first">
            <Typography variant="body2" sx={{ mb: 1.5 }}>
              Create, import or unlock your wallet in wallet setup, then come back here. A station joins with
              the same wallet; this page does not create another one.
            </Typography>
            <WrfButton variant="primary" onClick={() => navigate(WALLET_SETUP_PATH)}>
              Open wallet setup
            </WrfButton>
          </WrfAlert>
        )}
        {phraseFirst && passkeyCard}
      </Box>
    );
  }

  if (mode === 'choose') {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Typography variant="h6" component="h2">Set up your wallet</Typography>
        {passkeyCard}
        <Typography variant="body2" color="text.secondary">
          Your wallet identifies the station owner and receives any on-chain
          credits that are later recorded. It is non-custodial — only you hold
          the keys.
        </Typography>
        <Typography variant="body2" color="text.secondary">
          This wallet is not saved in this app or in your browser. After you
          leave this page, your recovery phrase is the only way to
          recover it.
        </Typography>
        <WrfCard
          variant="outlined"
          headerTitle="Create a new wallet"
          sx={{ cursor: 'pointer', '&:hover': { borderColor: 'primary.main' } }}
          onClick={() => setMode('create')}
        >
          <Typography variant="body2" color="text.secondary">
            Generate a brand-new recovery phrase in your browser.
          </Typography>
        </WrfCard>
        <Typography variant="caption" color="text.secondary">
          Already have a wallet? Signing in with an external browser wallet
          (e.g. MetaMask) is coming soon. For your safety, this site will never
          ask you to paste an existing recovery phrase or private key.
        </Typography>
      </Box>
    );
  }

  if (mode === 'create') {
    const words = createWallet?.mnemonic?.split(/\s+/) ?? [];
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <WrfButton variant="ghost" onClick={() => setMode('choose')} sx={{ alignSelf: 'flex-start' }}>
          Back
        </WrfButton>
        <Typography variant="h6" component="h2">Create a new wallet</Typography>
        {createError && <WrfAlert severity="error">{createError}</WrfAlert>}

        {!createWallet ? (
          <>
            <RecoveryLength strength={strength} onChange={setStrength} disabled={creating} />
            <WrfButton variant="primary" onClick={generateWallet} loading={creating}>
              Generate Wallet
            </WrfButton>
          </>
        ) : (
          <>
            <WrfAlert severity="warning" title="Back up your recovery phrase">
              Write all {createWallet.mnemonic?.split(' ').length} words down and store them somewhere safe and
              offline. <strong>This wallet is not saved in this app or in your
              browser: the recovery phrase is the only way to recover it.</strong>{' '}
              If you lose it, you lose access to your wallet and any funds. We
              never see or store this phrase.
            </WrfAlert>
            <MnemonicGrid mnemonic={createWallet.mnemonic ?? ''} />

            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
              <input
                type="checkbox"
                id="backup-confirm"
                checked={backupConfirmed}
                onChange={(e) => setBackupConfirmed(e.target.checked)}
              />
              <label htmlFor="backup-confirm" style={{ fontSize: '0.875rem' }}>
                I have securely backed up my recovery phrase.
              </label>
            </Box>

            {backupConfirmed && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Typography variant="subtitle2">
                  Confirm your backup — enter the requested words:
                </Typography>
                {verifyIndices.map((idx) => (
                  <WrfInput
                    key={idx}
                    label={`Word #${idx + 1}`}
                    value={verifyInputs[idx] ?? ''}
                    onChange={(e) =>
                      setVerifyInputs((prev) => ({ ...prev, [idx]: e.target.value }))
                    }
                    error={
                      !!verifyInputs[idx] &&
                      verifyInputs[idx].trim().toLowerCase() !== words[idx]
                    }
                    errorMessage="Does not match"
                    fullWidth
                  />
                ))}
              </Box>
            )}

            <WrfButton
              variant="primary"
              onClick={finishCreate}
              loading={loggingIn}
              disabled={!backupConfirmed || !verificationPassed || loggingIn}
            >
              Confirm &amp; Continue
            </WrfButton>
          </>
        )}
      </Box>
    );
  }

  // Pasting an existing recovery phrase / private key was removed (security
  // audit 2026-08-17). `mode` is now only 'choose' | 'create', both handled
  // above; this return is unreachable and exists for exhaustiveness.
  return null;
}

// ---------------------------------------------------------------------------
// Step 2 — Fund (optional faucet)
// ---------------------------------------------------------------------------

interface FundStepProps {
  address: string;
  onContinue: () => void;
}

/**
 * The faucet pays nothing until an operator funds it (owner ruling 2026-10-02 #14: faucet UI at H_F). Same
 * switch as /onboarding: only the exact build value `true` opens the claim (infra#1176 passes it through).
 */
function isFaucetOpen(): boolean {
  // Never on mainnet: zero balances at genesis, coins come from rewards only.
  return faucetOpenFrom(WRFCOIN_NETWORK_ID, import.meta.env?.VITE_FAUCET_OPEN);
}

export function FundStep({ address, onContinue }: FundStepProps) {
  const faucetOpen = isFaucetOpen();
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ txHash?: string; amount?: string } | null>(null);

  const claim = useCallback(async () => {
    setError('');
    setClaiming(true);
    try {
      // The canonical faucet contract (/api/onboarding/faucet/*) requires a
      // math-captcha challenge on every claim. The question is a simple
      // "What is A + B?" served to throttle drive-by API abuse, not to
      // distinguish humans — the onboarding wizard answers it inline so a
      // legitimate user isn't quizzed on arithmetic mid-flow.
      const challenge = await stationRegistrationService.requestFaucetChallenge();
      if (!challenge.challengeId || !challenge.question) {
        setError('Faucet challenge unavailable. Try again in a moment.');
        return;
      }
      const parts = challenge.question.match(/What is (\d+) \+ (\d+)\?/);
      if (!parts) {
        setError('Faucet returned an unrecognized challenge. Try again later.');
        return;
      }
      const answer = String(Number(parts[1]) + Number(parts[2]));
      const claimResult = await stationRegistrationService.claimFaucet(
        address,
        challenge.challengeId,
        answer,
      );
      if (!claimResult.success) {
        setError(claimResult.message || 'Faucet claim failed.');
        return;
      }
      setResult({ txHash: claimResult.txHash, amount: claimResult.amount });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Faucet claim failed.');
    } finally {
      setClaiming(false);
    }
  }, [address]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Typography variant="h6" component="h2">Fund your wallet (optional)</Typography>
      {faucetOpen && (
        <Typography variant="body2" color="text.secondary">
          Claim some free testnet WRF so your wallet can submit transactions.
          You can skip this and do it later.
        </Typography>
      )}
      <WrfAlert severity="warning" title="Testnet faucet">
        {FAUCET_DISCLAIMER}
      </WrfAlert>

      <Box>
        <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
          Your wallet address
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
          {address}
        </Box>
      </Box>

      {error && <WrfAlert severity="error">{error}</WrfAlert>}

      {!faucetOpen ? (
        <>
          <WrfAlert severity="info" title="The faucet is not funded yet">
            The testnet faucet has no WRF to give out yet. You can register your station now; it does not
            need test tokens.
          </WrfAlert>
          <WrfButton variant="primary" onClick={onContinue}>
            Continue without test tokens
          </WrfButton>
        </>
      ) : result ? (
        <WrfAlert severity="success" title="Funded!">
          {result.amount && <Typography variant="body2">Amount: {result.amount} WRF</Typography>}
          {result.txHash && (
            <Typography variant="body2">
              Tx: <code>{result.txHash.slice(0, 18)}…</code>
            </Typography>
          )}
        </WrfAlert>
      ) : (
        <WrfButton variant="primary" onClick={claim} loading={claiming} disabled={claiming}>
          Claim test WRF from the faucet
        </WrfButton>
      )}

      {faucetOpen && (
        <WrfButton variant="outline" onClick={onContinue}>
          {result ? 'Continue' : 'Skip for now'}
        </WrfButton>
      )}
    </Box>
  );
}

// ---------------------------------------------------------------------------
// Step 3 — Station details + provider key verification (Ambient; Ecowitt behind a switch)
// ---------------------------------------------------------------------------

/** The brands a station can connect through from this page. */
export type StationBrand = 'ambient' | 'ecowitt';

/**
 * Ecowitt on the connect page. Only the exact build value `true` shows the brand choice; the backend has its
 * own switch (ECOWITT_INGESTION_ENABLED) and refuses Ecowitt keys while that is off.
 */
export function isEcowittBrandEnabled(): boolean {
  return import.meta.env?.VITE_STATION_BRAND_ECOWITT === 'true';
}

interface BrandCopy {
  label: string;
  apiKeyLabel: string;
  appKeyLabel: string;
  whereKeys: string;
  hardwareExample: string;
}

export const BRAND_COPY: Record<StationBrand, BrandCopy> = {
  ambient: {
    label: 'Ambient Weather',
    apiKeyLabel: 'Ambient API Key',
    appKeyLabel: 'Ambient Application Key',
    whereKeys: 'from your Ambient account',
    hardwareExample: 'e.g. Ambient WS-2902',
  },
  ecowitt: {
    label: 'Ecowitt',
    apiKeyLabel: 'Ecowitt API Key',
    appKeyLabel: 'Ecowitt Application Key',
    whereKeys: 'from ecowitt.net: User Center, then Private Center',
    hardwareExample: 'e.g. Ecowitt GW1100 with WS69',
  },
};

function brandOf(form: { provider?: StationBrand }): StationBrand {
  return form.provider === 'ecowitt' ? 'ecowitt' : 'ambient';
}

export interface StationFormData {
  name: string;
  /** The owner explicitly chose this name, even if it matches the device name. */
  nameEdited?: boolean;
  /**
   * The values a detected device last wrote into name / latitude / longitude ('' where it wrote nothing). Kept
   * in the form, not read from the current device list, so a value is still known as the device's after the list
   * is emptied (a key edit, refused keys, a brand switch). Never sent anywhere.
   */
  deviceFill?: DeviceFill;
  latitude: string;
  longitude: string;
  location: string;
  apiKey: string;
  appKey: string;
  hardware: string;
  mac?: string;
  /** Absent means Ambient (the only brand before the Ecowitt switch). */
  provider?: StationBrand;
}

interface StationStepProps {
  form: StationFormData;
  setForm: React.Dispatch<React.SetStateAction<StationFormData>>;
  verified: boolean;
  setVerified: (v: boolean) => void;
  onContinue: () => void;
  /**
   * The devices the verified keys can read. Held by the page so that coming Back from Confirm keeps the
   * list (and the device picked); when omitted, the step keeps the list itself.
   */
  devices?: DetectedDevice[];
  setDevices?: (devices: DetectedDevice[]) => void;
}

// Keep labels clear of values that verification or the browser may fill in.
const stationFieldSlots = { inputLabel: { shrink: true, disableAnimation: true }, input: { notched: true } };

interface DeviceFill {
  name: string;
  latitude: string;
  longitude: string;
}

const NO_FILL: DeviceFill = { name: '', latitude: '', longitude: '' };

function fillOf(d: DetectedDevice | null): DeviceFill {
  if (!d) return NO_FILL;
  return {
    name: d.name || '',
    latitude: d.latitude != null ? toRegistrationCoordinate(Number(d.latitude)) : '',
    longitude: d.longitude != null ? toRegistrationCoordinate(Number(d.longitude)) : '',
  };
}

/**
 * Puts `next`'s name / coordinates (and MAC) in the form, or with `null` takes the last device's out. A field is
 * replaced only while it is blank or still holds what the last device wrote; a value the owner typed stays.
 */
function applyDevice(prev: StationFormData, next: DetectedDevice | null): StationFormData {
  const was = prev.deviceFill ?? NO_FILL;
  const fill = fillOf(next);
  const takeName = !prev.nameEdited && (prev.name === '' || prev.name === was.name);
  const takeLat = prev.latitude === '' || prev.latitude === was.latitude;
  const takeLon = prev.longitude === '' || prev.longitude === was.longitude;
  return {
    ...prev,
    name: takeName ? fill.name : prev.name,
    latitude: takeLat ? fill.latitude : prev.latitude,
    longitude: takeLon ? fill.longitude : prev.longitude,
    mac: next?.mac,
    deviceFill: {
      name: takeName ? fill.name : '',
      latitude: takeLat ? fill.latitude : '',
      longitude: takeLon ? fill.longitude : '',
    },
  };
}

export function StationStep({
  form, setForm, verified, setVerified, onContinue, devices: heldDevices, setDevices: setHeldDevices,
}: StationStepProps) {
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [ownDevices, setOwnDevices] = useState<DetectedDevice[]>([]);
  const devices = heldDevices ?? ownDevices;
  const setDevices = setHeldDevices ?? setOwnDevices;
  // With one device it is the device. With several, it is the one picked (none until the owner picks).
  const multiple = devices.length > 1;
  const device: DetectedDevice | null = multiple
    ? devices.find((d) => d.mac !== undefined && d.mac === form.mac) ?? null
    : devices[0] ?? null;
  const [locating, setLocating] = useState(false);
  // Monotonic token for the latest verify request. Editing a key bumps this so
  // any in-flight verify response for stale credentials is ignored on return.
  const verifySeq = useRef(0);
  const brand = brandOf(form);
  const copy = BRAND_COPY[brand];
  const ecowittOffered = isEcowittBrandEnabled();

  // A new brand starts over: its keys, its device list and its MAC are not the old brand's.
  const pickBrand = (next: StationBrand) => {
    if (next === brand) return;
    verifySeq.current += 1;
    setVerified(false);
    setDevices([]);
    setVerifying(false);
    setError('');
    // Name and coordinates the old device filled in go too (the new brand's device fills its own); a value the
    // owner typed or took from "Use my device's location" stays.
    setForm((prev) => ({ ...applyDevice(prev, null), provider: next, apiKey: '', appKey: '' }));
  };

  const update = (key: Exclude<keyof StationFormData, 'nameEdited' | 'deviceFill'>) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    const { value } = e.target;
    // Any key change invalidates a prior verification and supersedes any
    // verify request currently in flight (its late response must be ignored).
    if (key === 'apiKey' || key === 'appKey') {
      verifySeq.current += 1;
      setVerified(false);
      setDevices([]);
      // The request in flight is now stale and its `finally` will not clear the spinner, so clear it
      // here; otherwise Verify Keys stays disabled with nothing running.
      setVerifying(false);
      setForm((prev) => ({ ...applyDevice(prev, null), [key]: value }));
    } else if (key === 'name') {
      setForm((prev) => ({ ...prev, name: value, nameEdited: value !== '' }));
    } else if (key === 'latitude' || key === 'longitude') {
      // A typed coordinate is the owner's, even in the same 0.1 degree cell as the device's.
      setForm((prev) => ({ ...prev, [key]: value, deviceFill: { ...(prev.deviceFill ?? NO_FILL), [key]: '' } }));
    } else {
      setForm((prev) => ({ ...prev, [key]: value }));
    }
  };

  const pickDevice = (next: DetectedDevice) => {
    setError('');
    setForm((prev) => applyDevice(prev, next));
  };

  const useMyLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('Geolocation is not available in this browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          latitude: toRegistrationCoordinate(pos.coords.latitude),
          longitude: toRegistrationCoordinate(pos.coords.longitude),
          // The owner's position now, not the device's, even if both round to the same cell.
          deviceFill: { ...(prev.deviceFill ?? NO_FILL), latitude: '', longitude: '' },
        }));
        setLocating(false);
      },
      () => {
        setError('Could not read your location. Enter coordinates manually.');
        setLocating(false);
      },
      // 0.1 degree needs no high-accuracy reading.
      { enableHighAccuracy: false, timeout: 10000 },
    );
  }, [setForm]);

  const verifyKey = useCallback(async () => {
    const submittedApiKey = form.apiKey.trim();
    const submittedAppKey = form.appKey.trim();
    if (!submittedApiKey || !submittedAppKey) {
      setError(`Enter both your ${copy.label} API key and Application key.`);
      return;
    }
    // Token for this request; if the user edits a key while we're in flight,
    // `update()` bumps verifySeq.current and this response will be discarded.
    verifySeq.current += 1;
    const requestSeq = verifySeq.current;
    setError('');
    setVerifying(true);
    try {
      const result = await stationRegistrationService.verifyStationKey({
        provider: brand,
        apiKey: submittedApiKey,
        appKey: submittedAppKey,
      });
      // Ignore stale responses: the keys have changed since we fired this
      // request, so applying its result could wrongly mark new, unverified
      // credentials as verified.
      if (requestSeq !== verifySeq.current) {
        return;
      }
      if (!result.valid) {
        setVerified(false);
        setDevices([]);
        // No device any more: its MAC, name and coordinates go with it.
        setForm((prev) => applyDevice(prev, null));
        setError(result.message || `Those keys were not accepted. Double-check them in your ${copy.label} account.`);
        return;
      }
      const found = Array.isArray(result.devices) ? result.devices : [];
      setDevices(found);
      setVerified(true);
      if (found.length === 1) {
        setForm((prev) => applyDevice(prev, found[0]));
      } else {
        // Several devices (or none): nothing is picked for the owner. They choose below.
        setForm((prev) => applyDevice(prev, null));
      }
    } catch (err) {
      // Only surface errors for the still-current request.
      if (requestSeq !== verifySeq.current) {
        return;
      }
      setVerified(false);
      setError(err instanceof Error ? err.message : 'Key verification failed.');
    } finally {
      // Only clear the spinner if this is still the latest request, so a
      // stale resolve doesn't hide an in-flight newer verify.
      if (requestSeq === verifySeq.current) {
        setVerifying(false);
      }
    }
  }, [form.apiKey, form.appKey, brand, copy.label, setForm, setVerified, setDevices]);

  const latNum = Number(form.latitude);
  const lonNum = Number(form.longitude);
  const coordsValid =
    form.latitude.trim() !== '' &&
    form.longitude.trim() !== '' &&
    Number.isFinite(latNum) &&
    Number.isFinite(lonNum) &&
    latNum >= -90 &&
    latNum <= 90 &&
    lonNum >= -180 &&
    lonNum <= 180;

  const canContinue = verified && form.name.trim() !== '' && coordsValid && (!multiple || device !== null);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Typography variant="h6" component="h2">Your weather station</Typography>
      {ecowittOffered && (
        <Box
          component="fieldset"
          sx={{ border: 1, borderColor: 'divider', borderRadius: 1, m: 0, p: 2, display: 'flex', flexWrap: 'wrap', gap: 2 }}
          data-testid="station-brand-picker"
        >
          <Typography component="legend" variant="subtitle2" sx={{ px: 0.5 }}>
            Which brand is your station?
          </Typography>
          {(['ambient', 'ecowitt'] as const).map((b) => (
            <Box key={b} component="label" htmlFor={`station-brand-${b}`} sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 44, cursor: 'pointer' }}>
              <input
                type="radio"
                id={`station-brand-${b}`}
                name="station-brand"
                value={b}
                checked={brand === b}
                onChange={() => pickBrand(b)}
                aria-label={BRAND_COPY[b].label}
              />
              <Typography variant="body2" component="span">{BRAND_COPY[b].label}</Typography>
            </Box>
          ))}
        </Box>
      )}
      <Typography variant="body2" color="text.secondary">
        Provider: <strong>{copy.label}</strong>. Enter your API and
        Application keys ({copy.whereKeys}) so we can verify and read
        your station.
      </Typography>

      {error && <WrfAlert severity="error">{error}</WrfAlert>}

      <WrfInput
        label={copy.apiKeyLabel}
        slotProps={stationFieldSlots}
        type="password"
        value={form.apiKey}
        onChange={update('apiKey')}
        onBlur={() => {
          if (form.apiKey.trim() && form.appKey.trim() && !verified) {
            void verifyKey();
          }
        }}
        placeholder={`Your ${copy.apiKeyLabel}`}
        fullWidth
      />
      <WrfInput
        label={copy.appKeyLabel}
        slotProps={stationFieldSlots}
        type="password"
        value={form.appKey}
        onChange={update('appKey')}
        onBlur={() => {
          if (form.apiKey.trim() && form.appKey.trim() && !verified) {
            void verifyKey();
          }
        }}
        placeholder={`Your ${copy.appKeyLabel}`}
        fullWidth
      />

      <WrfButton variant="secondary" onClick={verifyKey} loading={verifying} disabled={verifying}>
        Verify Keys
      </WrfButton>

      {verified && multiple && (
        <Box
          component="fieldset"
          sx={{ border: 1, borderColor: 'divider', borderRadius: 1, m: 0, p: 2, display: 'flex', flexDirection: 'column', gap: 1 }}
        >
          <Typography component="legend" variant="subtitle2" sx={{ px: 0.5 }} data-testid="ambient-device-picker">
            Your {copy.label} account has {devices.length} stations. Which one do you want to connect?
          </Typography>
          {devices.map((d, i) => {
            const id = `ambient-device-${i}`;
            const checked = device === d;
            return (
              <Box
                key={d.mac ?? id}
                component="label"
                htmlFor={id}
                sx={{ display: 'flex', alignItems: 'center', gap: 1, cursor: d.mac ? 'pointer' : 'not-allowed', minHeight: 44 }}
              >
                <input
                  type="radio"
                  id={id}
                  name="ambient-device"
                  value={d.mac ?? ''}
                  checked={checked}
                  disabled={!d.mac}
                  onChange={() => pickDevice(d)}
                  aria-label={`${d.name || 'Unnamed station'}${d.mac ? ` (${d.mac})` : ''}`}
                />
                <Typography variant="body2" component="span">
                  <strong>{d.name || 'Unnamed station'}</strong>{' '}
                  <Typography component="span" variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>
                    {d.mac ?? 'no MAC reported, cannot be connected'}
                  </Typography>
                </Typography>
              </Box>
            );
          })}
        </Box>
      )}

      {verified && (
        <WrfAlert severity="success" title="Keys verified">
          {device ? (
            <>
              <Typography variant="body2">
                Detected device: <strong>{device.name}</strong>
                {device.mac ? ` (${device.mac})` : ''}
              </Typography>
              {device.latitude != null && device.longitude != null && (
                <Typography variant="body2">
                  Reported location (rounded to 0.1°):{' '}
                  {toRegistrationCoordinate(Number(device.latitude))}, {toRegistrationCoordinate(Number(device.longitude))}
                </Typography>
              )}
            </>
          ) : (
            <Typography variant="body2">
              {multiple ? 'Your keys are valid. Pick a station above.' : 'Your keys are valid.'}
            </Typography>
          )}
        </WrfAlert>
      )}

      <WrfAlert severity="info">
        Your {copy.label} keys are transmitted over HTTPS and stored{' '}
        <strong>encrypted server-side</strong>. They are only used to read your
        station&apos;s observations.
      </WrfAlert>

      <WrfInput
        label="Station name"
        slotProps={stationFieldSlots}
        value={form.name}
        onChange={update('name')}
        placeholder="e.g. Backyard Station"
        helperText={STATION_NAME_PUBLIC_NOTICE}
        fullWidth
      />

      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
        <WrfInput
          label="Latitude"
          slotProps={stationFieldSlots}
          value={form.latitude}
          onChange={update('latitude')}
          placeholder="37.7749"
          sx={{ flex: 1, minWidth: 140 }}
        />
        <WrfInput
          label="Longitude"
          slotProps={stationFieldSlots}
          value={form.longitude}
          onChange={update('longitude')}
          placeholder="-122.4194"
          sx={{ flex: 1, minWidth: 140 }}
        />
      </Box>
      <Typography variant="caption" color="text.secondary" data-testid="station-location-rounding-notice">
        {STATION_LOCATION_ROUNDING_NOTICE}
      </Typography>
      <WrfButton variant="ghost" size="sm" onClick={useMyLocation} loading={locating} sx={{ alignSelf: 'flex-start' }}>
        Use my device&apos;s location
      </WrfButton>

      <WrfInput
        label="Location label (optional)"
        slotProps={stationFieldSlots}
        value={form.location}
        onChange={update('location')}
        placeholder="e.g. San Francisco, CA"
        fullWidth
      />
      <WrfInput
        label="Hardware model (optional)"
        slotProps={stationFieldSlots}
        value={form.hardware}
        onChange={update('hardware')}
        placeholder={copy.hardwareExample}
        fullWidth
      />

      <WrfButton
        variant="primary"
        onClick={onContinue}
        disabled={!canContinue}
        sx={(theme) => ({
          transitionProperty: 'box-shadow',
          '&.Mui-disabled': theme.palette.mode === 'light' ? lightDisabledButton : darkDisabledButton,
        })}
      >
        Review &amp; Register
      </WrfButton>
      {!verified && (
        <Typography variant="caption" color="text.secondary">
          Verify your {copy.label} keys to continue.
        </Typography>
      )}
      {verified && multiple && !device && (
        <Typography variant="caption" color="text.secondary">
          Pick which station to connect to continue.
        </Typography>
      )}
    </Box>
  );
}

// ---------------------------------------------------------------------------
// Step 4 — Confirm & submit
// ---------------------------------------------------------------------------

interface ConfirmStepProps {
  address: string;
  form: StationFormData;
  ownerKind?: OwnerKind;
  /** A brand-new wallet still in memory, able to sign for its station once. */
  ownershipSigner?: StationOwnershipSigner;
  /** Back to the station details, keeping everything entered. */
  onBack?: () => void;
}

interface RewardProgressPresentation {
  severity: 'info' | 'success' | 'warning';
  title: string;
  detail: React.ReactNode;
}

function presentRewardProgress(
  progress: StationRewardProgress,
): RewardProgressPresentation {
  switch (progress.state) {
  case 'AWAITING_OBSERVATION':
    return {
      severity: 'info',
      title: 'Awaiting first observation',
      detail:
          'No accepted reward-eligible observation is recorded for this station yet.',
    };
  case 'OBSERVATION_RECEIVED':
    return {
      severity: 'info',
      title: 'Observation received',
      detail: (
        <>
            {progress.nodeEvidenceVersion === 1
              ? 'The node recorded your observation. Payment has yet to be confirmed.'
              : <>Your observation entered verification at <strong>{progress.observation?.acceptedAt}</strong>. This is not a reward receipt.</>}
          </>
      ),
    };
  case 'VERIFYING':
    return {
      severity: 'info',
      title: 'Verification in progress',
      detail: (
        <>
            {progress.contribution?.approvals} of{' '}
            {progress.contribution?.requiredQuorum} required oracle approvals
            are recorded. No contribution reward is recorded yet.
          </>
      ),
    };
  case 'QUORUM_REACHED':
    return {
      severity: 'info',
      title: 'Oracle quorum reached',
      detail:
          'The required approvals are recorded. The reveal and exact contribution reward are not yet final.',
    };
  case 'FINALIZING_REWARD':
    return {
      severity: 'info',
      title: 'Reward recorded, finalizing',
      detail: (
        <>
            Exact reward entry: <strong>{progress.reward?.amountBaseUnits} base units</strong>{' '}
            in block <strong>{progress.reward?.blockHeight}</strong>. It is not
            presented as final until canonical finality and account
            reconciliation are proven.
          </>
      ),
    };
  case 'REWARDED':
    return {
      severity: 'success',
      title: 'Rewarded',
      detail: (
        <>
            {progress.nodeEvidenceVersion === 1 ? 'The node reports a finalized contribution reward of ' : 'Finalized contribution reward: '}
            <strong>{progress.reward?.amountBaseUnits} base units</strong> in
            block <strong>{progress.reward?.blockHeight}</strong>, reconciled
            to this station owner under{' '}
            <strong>{progress.reward?.finalityPolicy}</strong> finality.
          </>
      ),
    };
  case 'UNKNOWN':
  default:
    return {
      severity: 'warning',
      title: 'Reward progress unavailable',
      detail: progress.diagnostic?.code
        ? `The evidence is incomplete or stale (${progress.diagnostic.code}). No reward is claimed.`
        : 'The evidence is incomplete or stale. No reward is claimed.',
    };
  }
}

export function StationRewardProgressPanel({
  stationId,
  ownershipSigner,
}: {
  stationId: string;
  /** A brand-new wallet still in memory, able to sign for its station once. */
  ownershipSigner?: StationOwnershipSigner;
}) {
  const activeOwner = useSyncExternalStore(subscribeAuthToken, () => readJwtSubject(getAuthToken()));
  const request = useRef(0);
  const [progress, setProgress] = useState<StationRewardProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const refresh = useCallback(async () => {
    const sequence = ++request.current;
    setLoading(true);
    setLoadError(false);
    try {
      const next = await stationRegistrationService.getStationRewardProgress(stationId);
      if (sequence === request.current) setProgress(next);
    } catch {
      if (sequence === request.current) {
        setProgress(null);
        setLoadError(true);
      }
    } finally {
      if (sequence === request.current) setLoading(false);
    }
  }, [stationId]);

  useEffect(() => {
    void refresh();
    return () => { request.current += 1; };
  }, [refresh, activeOwner]);

  // Hide the previous owner's card immediately, including during a new
  // request or a late response from the old authenticated session.
  const differentOwner = progress?.nodeEvidenceVersion === 1
    && (!activeOwner || progress.ownerAddress.toLowerCase() !== activeOwner.toLowerCase());

  if (loading && !progress) {
    return (
      <WrfAlert severity="info" title="Checking reward progress">
        Reading the authenticated evidence projection for this station.
      </WrfAlert>
    );
  }

  if (loadError || !progress || differentOwner || progress.stationId !== stationId) {
    return (
      <>
        <WrfAlert severity="warning" title="Reward progress unavailable">
          The evidence service could not confirm this station&apos;s reward
          state. No reward is claimed.
        </WrfAlert>
        <WrfButton variant="outline" onClick={refresh} loading={loading}>
          Retry reward progress
        </WrfButton>
      </>
    );
  }

  const presentation = presentRewardProgress(progress);
  const registration = progress.chainRegistration ?? null;
  return (
    <LoadedRewardProgress
      progress={progress}
      presentation={presentation}
      registration={registration}
      ownershipSigner={ownershipSigner}
      refresh={refresh}
      loading={loading}
    />
  );
}

function LoadedRewardProgress({
  progress, presentation, registration, ownershipSigner, refresh, loading,
}: {
  progress: StationRewardProgress;
  presentation: ReturnType<typeof presentRewardProgress>;
  registration: StationRewardProgress['chainRegistration'] | null;
  ownershipSigner?: StationOwnershipSigner;
  refresh: () => void;
  loading: boolean;
}) {
  // The server has answered. Unless the station is waiting for exactly this signature (the server
  // reports no registration state, or another one), the in-memory key has no use and is dropped.
  const waitingForSignature = registration?.state === 'needs_owner_signature';
  useEffect(() => {
    if (ownershipSigner && !waitingForSignature) ownershipSigner.release();
  }, [ownershipSigner, waitingForSignature]);
  // Until the station is registered on chain nothing it sends can earn, so "awaiting first observation"
  // would mislead; the registration notice is the whole story then.
  const showRewardProgress = !registration || registration.state === 'earning';
  return (
    <>
      {registration && (
        <StationChainRegistrationNotice
          registration={registration}
          ownerAddress={progress.ownerAddress}
          signer={ownershipSigner}
          onChanged={refresh}
        />
      )}
      {showRewardProgress && (
        <WrfAlert severity={presentation.severity} title={presentation.title}>
          {presentation.detail}
        </WrfAlert>
      )}
      <Typography variant="caption" color="text.secondary">
        Evidence checked {progress.asOf}
      </Typography>
      <WrfButton variant="outline" onClick={refresh} loading={loading}>
        Refresh reward progress
      </WrfButton>
    </>
  );
}

export function ConfirmStep({ address, form, ownerKind = 'phrase', ownershipSigner, onBack }: ConfirmStepProps) {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [macTaken, setMacTaken] = useState(false);
  const [stationId, setStationId] = useState<string | null>(null);
  const [foundName, setFoundName] = useState<string | null>(null);
  // Set when the result is not known; with `likelyDone` there is nothing more to send.
  const [unclear, setUnclear] = useState<StationUnclearError | null>(null);
  // Going back to the details makes this step anew, so one attempt covers exactly one filled-in form.
  const [attempt] = useState(() => new StationRegisterAttempt(stationRegistrationService));

  const submit = useCallback(async () => {
    setError('');
    setMacTaken(false);
    setUnclear(null);
    setSubmitting(true);
    try {
      const outcome = await attempt.submit({
        name: form.name.trim(),
        latitude: coarsenCoordinate(Number(form.latitude)),
        longitude: coarsenCoordinate(Number(form.longitude)),
        location: form.location.trim() || undefined,
        provider: brandOf(form),
        apiKey: form.apiKey.trim(),
        appKey: form.appKey.trim() || undefined,
        hardware: form.hardware.trim() || undefined,
        mac: form.mac,
      });
      if (outcome.kind === 'found') setFoundName(outcome.name);
      else setStationId(outcome.result.stationId);
    } catch (err) {
      if (err instanceof StationUnclearError) { setUnclear(err); return; }
      if (isMacTakenError(err)) {
        setMacTaken(true);
        return;
      }
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  }, [form, attempt]);

  if (stationId) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'center' }}>
        <Typography variant="h4" component="h2" sx={{ fontWeight: 700 }}>
          Station registered
        </Typography>
        {ownerKind === 'passkey'
          ? <PasskeyNotEarningYet />
          : <StationRewardProgressPanel stationId={stationId} ownershipSigner={ownershipSigner} />}
        <WrfCard variant="filled">
          <Typography variant="subtitle2" gutterBottom>
            Station ID
          </Typography>
          <Chip label={stationId} sx={{ fontFamily: 'monospace' }} />
        </WrfCard>
        <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', justifyContent: 'center' }}>
          <WrfButton variant="primary" onClick={() => navigate('/map')}>
            View on the Map
          </WrfButton>
          <WrfButton variant="outline" onClick={() => navigate('/')}>
            Return to Dashboard
          </WrfButton>
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Typography variant="h6" component="h2">Confirm &amp; register</Typography>
      {foundName !== null && <StationFoundNotice name={foundName} />}
      {unclear && <WrfAlert severity={unclear.likelyDone ? 'info' : 'warning'}>{unclear.message}</WrfAlert>}
      {error && <WrfAlert severity="error">{error}</WrfAlert>}
      {macTaken && (
        <WrfAlert severity="error" title="This station is already connected">
          The station {form.mac ? <strong>{form.mac}</strong> : null} is already registered on WRFCoin (a station
          can be connected only once), so it was not registered again. If your {BRAND_COPY[brandOf(form)].label} account has another station, go
          back and pick it.
        </WrfAlert>
      )}
      <WrfCard variant="outlined">
        <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 2, rowGap: 1 }}>
          <Typography component="dt" variant="body2" color="text.secondary">Owner</Typography>
          <Typography component="dd" variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>
            {address}{ownerKind === 'passkey' ? ' (passkey wallet)' : ''}
          </Typography>
          <Typography component="dt" variant="body2" color="text.secondary">Name</Typography>
          <Typography component="dd" variant="body2">{form.name}</Typography>
          <Typography component="dt" variant="body2" color="text.secondary">Coordinates</Typography>
          <Typography component="dd" variant="body2">
            {toRegistrationCoordinate(Number(form.latitude))}, {toRegistrationCoordinate(Number(form.longitude))} (rounded to 0.1°)
          </Typography>
          {form.location && (
            <>
              <Typography component="dt" variant="body2" color="text.secondary">Location</Typography>
              <Typography component="dd" variant="body2">{form.location}</Typography>
            </>
          )}
          {form.hardware && (
            <>
              <Typography component="dt" variant="body2" color="text.secondary">Hardware</Typography>
              <Typography component="dd" variant="body2">{form.hardware}</Typography>
            </>
          )}
          <Typography component="dt" variant="body2" color="text.secondary">Provider</Typography>
          <Typography component="dd" variant="body2">{BRAND_COPY[brandOf(form)].label}</Typography>
          {form.mac && (
            <>
              <Typography component="dt" variant="body2" color="text.secondary">Device MAC</Typography>
              <Typography component="dd" variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }} data-testid="confirm-device-mac">
                {form.mac}
              </Typography>
            </>
          )}
        </Box>
      </WrfCard>
      {ownerKind === 'passkey' && <PasskeyNotEarningYet />}
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
        {onBack && (
          <WrfButton variant="outline" onClick={onBack} disabled={submitting}>
            Back to edit details
          </WrfButton>
        )}
        <WrfButton variant="primary" onClick={submit} loading={submitting} disabled={submitting || macTaken || Boolean(unclear?.likelyDone) || foundName !== null}>
          Register Station
        </WrfButton>
      </Box>
    </Box>
  );
}

// ---------------------------------------------------------------------------
// Page shell
// ---------------------------------------------------------------------------

/** The longest a brand-new wallet's key is held in memory for the station ownership signature. */
export const OWNERSHIP_SIGNER_MAX_MS = 10 * 60 * 1000;

/**
 * Holds a brand-new wallet's ownership signer for the page, and lets go of it as early as possible.
 * `release` on the held signer drops the key AND takes the signer out of page state, so nothing can
 * keep offering a dead key. The key is also dropped when the page unmounts and after `maxMs`.
 */
export function useHeldOwnershipSigner(maxMs: number = OWNERSHIP_SIGNER_MAX_MS) {
  const [held, setHeld] = useState<StationOwnershipSigner | undefined>(undefined);
  const heldRef = useRef<StationOwnershipSigner | undefined>(undefined);
  heldRef.current = held;
  // Leaving the page drops the key, whether or not the proof was handed in.
  useEffect(() => () => heldRef.current?.release(), []);
  // So does time.
  useEffect(() => {
    if (!held) return undefined;
    const timer = setTimeout(() => held.release(), maxMs);
    return () => clearTimeout(timer);
  }, [held, maxMs]);
  const hold = useCallback((signer?: StationOwnershipSigner) => {
    heldRef.current?.release();
    if (!signer) {
      setHeld(undefined);
      return;
    }
    let released = false;
    const wrapped: StationOwnershipSigner = {
      sign: (stationId, chain) => {
        if (released) throw new Error('This wallet is no longer held on this page.');
        return signer.sign(stationId, chain);
      },
      release: () => {
        if (released) return;
        released = true;
        signer.release();
        setHeld((current) => (current === wrapped ? undefined : current));
      },
    };
    // An object in state; wrapped so React does not call it.
    setHeld(() => wrapped);
  }, []);
  return [held, hold] as const;
}

export default function ConnectStationPage() {
  const [activeStep, setActiveStep] = useState(0);
  // Only the public chain address crosses into page state (see
  // WalletStepProps.onAuthenticated); the signing account never does.
  const [walletAddress, setWalletAddress] = useState<string>('');
  const [ownerKind, setOwnerKind] = useState<OwnerKind>('phrase');
  // A brand-new wallet's ownership signer (see WalletStepProps): one kind of signature, then released.
  // It is dropped on unmount, after ten minutes, and as soon as it is no longer needed.
  const [ownershipSigner, holdOwnershipSigner] = useHeldOwnershipSigner();
  const [verified, setVerified] = useState(false);
  const [devices, setDevices] = useState<DetectedDevice[]>([]);
  const [form, setForm] = useState<StationFormData>({
    name: '',
    latitude: '',
    longitude: '',
    location: '',
    apiKey: '',
    appKey: '',
    hardware: '',
    mac: undefined,
  });

  const renderStep = () => {
    switch (activeStep) {
    case 0:
      return (
        <WalletStep
          onAuthenticated={(address, kind = 'phrase', signer) => {
            setWalletAddress(address);
            setOwnerKind(kind);
            holdOwnershipSigner(signer);
            // The faucet step claims for the phrase wallet; a passkey wallet has its own faucet button on
            // its own page and needs no WRF to register, so it goes straight to the station. On mainnet there
            // is no faucet, so every wallet does.
            setActiveStep(kind === 'passkey' || IS_MAINNET ? STATION_STEP : FUND_STEP);
          }}
        />
      );
    case 1:
      return (
        <FundStep
          address={walletAddress}
          onContinue={() => setActiveStep(2)}
        />
      );
    case 2:
      return (
        <StationStep
          form={form}
          setForm={setForm}
          verified={verified}
          setVerified={setVerified}
          devices={devices}
          setDevices={setDevices}
          onContinue={() => setActiveStep(3)}
        />
      );
    case 3:
      return (
        <ConfirmStep
          address={walletAddress}
          form={form}
          ownerKind={ownerKind}
          ownershipSigner={ownershipSigner}
          onBack={() => setActiveStep(2)}
        />
      );
    default:
      return null;
    }
  };

  return (
    <Box sx={{ maxWidth: 760, mx: 'auto', py: 4, px: 2 }}>
      <Typography variant="h4" component="h1" sx={{ fontWeight: 700, mb: 1, textAlign: 'center' }}>
        Connect Your Weather Station
      </Typography>
      <Typography variant="body1" color="text.secondary" sx={{ mb: 4, textAlign: 'center' }}>
        {isEcowittBrandEnabled() ? 'Register your Ambient Weather or Ecowitt station.' : 'Register your Ambient station.'} Observation and reward progress are
        reported separately when authoritative evidence is available.
      </Typography>

      <Stepper activeStep={VISIBLE_STEPS.indexOf(activeStep)} alternativeLabel sx={{ mb: 4 }}>
        {VISIBLE_STEPS.map(i => (
          <Step key={STEPS[i]} completed={activeStep > i}>
            <StepLabel optional={i === FUND_STEP ? <Typography variant="caption">Optional</Typography> : undefined}>
              {STEPS[i]}
            </StepLabel>
          </Step>
        ))}
      </Stepper>

      <WrfCard>
        <Box sx={{ p: 1 }}>{renderStep()}</Box>
      </WrfCard>
    </Box>
  );
}
