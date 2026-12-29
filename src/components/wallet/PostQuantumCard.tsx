import React, { useCallback, useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import { WrfCard } from '../DesignSystem/WrfCard';
import { WrfBadge } from '../DesignSystem/WrfBadge';
import { WrfButton } from '../DesignSystem/WrfButton';
import { WrfInput } from '../DesignSystem/WrfInput';
import { WrfAlert } from '../DesignSystem/WrfAlert';
import { palette } from '../DesignSystem/tokens';
import {
  fetchTaggedKeyStatus,
  submitTaggedKeyUpgrade,
  type TaggedKeyStatus,
} from '../../services/walletCrypto/pqWalletClient';
import { IS_MAINNET } from '../../config/network';
import { stationBound } from '../../services/stationBoundWallets';
import { ApiError } from '../../utils/apiError';

export const PQ_UPGRADE_WARNING =
  'Upgrading derives a FIPS 204 ML-DSA-65 post-quantum key from your existing recovery phrase — your address and backup phrase stay the same. Once active on-chain, classical Ed25519-only signatures are permanently disabled for this address and any existing device session keys are revoked.';

/** Always shown before upgrading: station management with an upgraded account comes in a later release. */
export const PQ_STATION_NOTICE =
  'Station owners, please wait. Managing a weather station (transfer, relay key, recovery) with an upgraded account is coming in a later release. If this account owns a station, wait for that release before upgrading.';
/**
 * The upgrade cannot be undone, and an upgraded account cannot manage a station yet (transfer, relay key, recovery).
 * So it is offered only once every check has answered "no station". An account that owns one, or could not be
 * checked, gets one of these explanations instead: no upgrade button, nothing to tick, nothing it has to do.
 */
export const PQ_STATION_OWNER_TITLE = 'Not available for station owners yet';
export const PQ_STATION_OWNER_NOTICE =
  'This account owns a weather station. An upgraded account cannot manage a station yet (transfer, relay key, recovery), and the upgrade cannot be undone. Support for stations is coming in a later release.';
export const PQ_STATION_UNKNOWN_TITLE = 'Not available right now';
export const PQ_STATION_UNKNOWN_NOTICE =
  'We could not check whether this account owns a weather station. An upgraded account cannot manage a station yet, and the upgrade cannot be undone, so it is not offered until that check works. Support for stations is coming in a later release.';
export const PQ_STATION_CHECKING_NOTICE = 'Checking whether this account owns a weather station…';
export const PQ_STATION_NOTHING_TO_DO =
  'You do not need to do anything. Your wallet, your station and your recovery words keep working as they do now.';
export const PQ_UPGRADE_GUARD_OWNER_ERROR =
  'This wallet cannot upgrade to post-quantum signing yet because it owns a weather station or is named on a pending station recovery. Nothing was changed; keep using this wallet as it is.';
export const PQ_UPGRADE_GUARD_RECIPIENT_ERROR =
  'This wallet has already upgraded to post-quantum signing, so it cannot receive a weather station or pending recovery right now. Use a wallet that has not upgraded yet.';
/** Translate structured chain guard refusal codes (never message substrings) into plain language. */
export function formatPqUpgradeError(err: unknown): string {
  if (err instanceof ApiError && (err.status === 409 || err.status === 422)) {
    const code = typeof err.details?.code === 'string' ? err.details.code : undefined;
    if (
      code === 'TAGGED_KEY_UPGRADE_STATION_OWNER' ||
      code === 'SP_STATION_OWNER_UPGRADE_REFUSED'
    ) {
      return PQ_UPGRADE_GUARD_OWNER_ERROR;
    }
    if (code === 'SP_STATION_UPGRADED_RECIPIENT') {
      return PQ_UPGRADE_GUARD_RECIPIENT_ERROR;
    }
  }
  const message = err instanceof Error ? err.message : '';
  return message || 'Unable to submit post-quantum upgrade.';
}
export const PQ_HELP_URL = 'https://github.com/wrfcoin/testnet-support/issues/new/choose';

/** Both signing keys come from one recovery phrase, so the upgrade adds no second way to recover the wallet. */
export const PQ_ONE_PHRASE_NOTICE =
  'Both signatures come from the same recovery phrase. This is not a second factor and not a second backup: anyone who has the words can sign with both keys, and if you lose the words you lose both.';

/**
 * Shown to every account before upgrading (this card does not read the allowlist): an upgraded account cannot
 * change its existing on-chain send allowlist yet. Same wording as the phone app.
 */
export const PQ_ALLOWLIST_TITLE = 'Finish your on-chain allowlist changes first';
export const PQ_ALLOWLIST_NOTICE =
  "After the upgrade you cannot change this account's on-chain send allowlist yet. Add or remove any addresses, and let any waiting changes take effect, before you upgrade.";
export const PQ_ALLOWLIST_CONFIRM_LABEL = 'My on-chain allowlist changes are finished.';

/**
 * Shown to every account before upgrading (this card does not read node bonds): the upgrade is refused while the
 * account owns a node bond. Same wording as the phone app.
 */
export const PQ_NODE_BOND_TITLE = 'Withdraw any node bond first';
export const PQ_NODE_BOND_NOTICE =
  'An account that owns a node bond cannot be upgraded. If this account bonded a node, withdraw that bond first, then upgrade.';
export const PQ_NODE_BOND_CONFIRM_LABEL = 'This account has no node bond, or I have withdrawn it.';

/**
 * 'none' only when every check ran and answered "no station" (this browser's record, the phone station and the
 * "my stations" list); with anything else, including a check that is switched off, the upgrade is not offered.
 */
export type PqStationCheck = 'checking' | 'none' | 'owns' | 'unknown';

const mono = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const bodySx = { color: palette.text.secondary, fontSize: '0.875rem', m: 0 } as const;
const tickSx = { m: 0, mt: 0.5, alignItems: 'flex-start', '& .MuiFormControlLabel-label': { fontSize: '0.875rem', pt: 1 } } as const;

function NoticeTick({ checked, disabled, onChange, label, testId }: {
  checked: boolean; disabled: boolean; onChange: (v: boolean) => void; label: string; testId: string;
}) {
  return (
    <FormControlLabel
      sx={tickSx}
      control={
        <Checkbox
          checked={checked}
          disabled={disabled}
          onChange={e => onChange(e.target.checked)}
          inputProps={{ 'data-testid': testId } as React.InputHTMLAttributes<HTMLInputElement>}
        />
      }
      label={label}
    />
  );
}

type Props = {
  ownerAddress: string | null;
  /** Owner-only read of this account's phone station: resolves true when it has one. */
  hasPhoneStation?: () => Promise<boolean>;
  /** Owner-only read of every station this account owns ("my stations"); omitted when that switch is off. */
  hasServerStation?: () => Promise<boolean>;
};

export default function PostQuantumCard({ ownerAddress, hasPhoneStation, hasServerStation }: Props) {
  const [status, setStatus] = useState<TaggedKeyStatus | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [txHash, setTxHash] = useState('');
  const [error, setError] = useState('');
  const [stationCheck, setStationCheck] = useState<PqStationCheck>('checking');
  const [refreshes, setRefreshes] = useState(0);
  const [allowlistAck, setAllowlistAck] = useState(false);
  const [nodeBondAck, setNodeBondAck] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const upgradeOffered = Boolean(ownerAddress && status && status.feature_active_at_next_height && !status.upgraded);

  const load = useCallback(async () => {
    if (!ownerAddress) {
      setStatus(null);
      return;
    }
    try {
      setStatus(await fetchTaggedKeyStatus(ownerAddress));
    } catch {
      setStatus(null);
    }
  }, [ownerAddress]);

  useEffect(() => {
    void load();
  }, [load]);

  // Reads this browser's station record, the phone station and, with "my stations" on, every station the account
  // owns. A read that fails, or is switched off, counts as "could not check".
  const readStations = useCallback(async (): Promise<PqStationCheck> => {
    const local = stationBound(ownerAddress);
    if (local.bound) return 'owns';
    try {
      const found = await Promise.all([hasPhoneStation, hasServerStation].map(read => (read ? read() : false)));
      if (found.some(Boolean)) return 'owns';
    } catch {
      return 'unknown';
    }
    return local.unreadable || !hasPhoneStation || !hasServerStation ? 'unknown' : 'none';
  }, [ownerAddress, hasPhoneStation, hasServerStation]);

  // Only while an upgrade could be offered, and again on Refresh.
  useEffect(() => {
    if (!upgradeOffered) return undefined;
    let live = true;
    setStationCheck('checking');
    void readStations().then(result => { if (live) setStationCheck(result); });
    return () => { live = false; };
  }, [upgradeOffered, readStations, refreshes]);

  if (!ownerAddress || !status || (!status.feature_active_at_next_height && !status.upgraded)) {
    return null;
  }

  const canUpgrade = stationCheck === 'none';
  const acksGiven = allowlistAck && nodeBondAck;
  const refresh = () => { setRefreshes(n => n + 1); void load(); };
  const runUpgrade = async () => {
    const pw = passwordRef.current?.value ?? '';
    if (!pw || busy || !acksGiven || !canUpgrade) return;
    setBusy(true);
    setError('');
    try {
      // Again right before signing: a station may have been registered since the card was opened.
      const stations = await readStations();
      if (stations !== 'none') {
        setConfirming(false);
        setStationCheck(stations);
        return;
      }
      const res = await submitTaggedKeyUpgrade(ownerAddress, pw);
      if (passwordRef.current) passwordRef.current.value = '';
      setTxHash(res.txHash);
      setConfirming(false);
      void load();
    } catch (e) {
      setError(formatPqUpgradeError(e));
    } finally {
      if (passwordRef.current) passwordRef.current.value = '';
      setBusy(false);
    }
  };

  return (
    <WrfCard
      headerTitle="Post-quantum hybrid signatures"
      headerAction={
        <WrfButton variant="ghost" size="sm" onClick={refresh} disabled={busy} startIcon={<RefreshIcon fontSize="small" />}>
          Refresh
        </WrfButton>
      }
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <ShieldOutlinedIcon fontSize="small" sx={{ color: palette.text.secondary }} />
          <WrfBadge
            status={status.upgraded ? 'active' : 'neutral'}
            label={
              status.upgraded
                ? `Active · ${status.suite_name ?? 'HybridEd25519MlDsa65'}`
                : canUpgrade ? 'Classical Ed25519 (Upgrade available)' : 'Classical Ed25519'
            }
          />
        </Box>

        {status.upgraded ? (
          <>
            <Typography sx={bodySx}>
              This wallet signs transfers with both Ed25519 and ML-DSA. Standalone classical signatures are
              permanently disabled on-chain.
            </Typography>
            <Typography sx={bodySx} data-testid="pq-one-phrase">{PQ_ONE_PHRASE_NOTICE}</Typography>
            {status.key_id && (
              <Typography sx={{ ...bodySx, fontFamily: mono, fontSize: '0.75rem', wordBreak: 'break-all' }}>
                Key ID: {status.key_id.slice(0, 16)}…{status.key_id.slice(-12)}
              </Typography>
            )}
          </>
        ) : !canUpgrade ? (
          stationCheck === 'checking' ? (
            <Typography role="status" sx={bodySx} data-testid="pq-station-checking-notice">{PQ_STATION_CHECKING_NOTICE}</Typography>
          ) : (
            <WrfAlert
              severity="info"
              title={stationCheck === 'owns' ? PQ_STATION_OWNER_TITLE : PQ_STATION_UNKNOWN_TITLE}
              data-testid={stationCheck === 'owns' ? 'pq-station-owner-notice' : 'pq-station-unknown-notice'}
            >
              {stationCheck === 'owns' ? PQ_STATION_OWNER_NOTICE : PQ_STATION_UNKNOWN_NOTICE}
              <Typography sx={{ fontSize: '0.875rem', m: 0, mt: 1 }}>{PQ_STATION_NOTHING_TO_DO}</Typography>
              <Typography sx={{ fontSize: '0.875rem', m: 0, mt: 1 }}>
                {IS_MAINNET ? 'Mainnet support is unconfirmed. Leave your account unchanged.' : (
                  <>Testnet only · <a href={PQ_HELP_URL} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>Ask for help</a> on the public tracker.</>
                )} Keep wallet addresses, station details, recovery words and passwords private.
              </Typography>
            </WrfAlert>
          )
        ) : (
          <>
            <Typography sx={bodySx}>The upgrade is optional and cannot be undone. {PQ_UPGRADE_WARNING}</Typography>
            <Typography sx={bodySx} data-testid="pq-one-phrase">{PQ_ONE_PHRASE_NOTICE}</Typography>
            <WrfAlert severity="info" data-testid="pq-station-notice">{PQ_STATION_NOTICE}</WrfAlert>
            <WrfAlert severity="warning" title={PQ_ALLOWLIST_TITLE} data-testid="pq-allowlist-notice">
              {PQ_ALLOWLIST_NOTICE}
              <NoticeTick
                checked={allowlistAck}
                disabled={busy}
                onChange={setAllowlistAck}
                label={PQ_ALLOWLIST_CONFIRM_LABEL}
                testId="pq-allowlist-ack"
              />
            </WrfAlert>
            <WrfAlert severity="warning" title={PQ_NODE_BOND_TITLE} data-testid="pq-node-bond-notice">
              {PQ_NODE_BOND_NOTICE}
              <NoticeTick
                checked={nodeBondAck}
                disabled={busy}
                onChange={setNodeBondAck}
                label={PQ_NODE_BOND_CONFIRM_LABEL}
                testId="pq-node-bond-ack"
              />
            </WrfAlert>
            {txHash && (
              <WrfAlert severity="success">
                Post-quantum upgrade submitted (tx {txHash.slice(0, 12)}…). It takes effect once included in the next
                block.
              </WrfAlert>
            )}
            {error && <WrfAlert severity="error">{error}</WrfAlert>}
            {confirming ? (
              <Box
                component="form"
                noValidate
                aria-label="Confirm post-quantum upgrade"
                data-testid="pq-upgrade-confirm"
                // Enter in the password field submits too; runUpgrade itself refuses until every tick is given.
                onSubmit={(e: React.FormEvent) => { e.preventDefault(); void runUpgrade(); }}
                sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, p: 1.5, borderRadius: '10px', backgroundColor: palette.background.row }}
              >
                <Typography sx={{ fontWeight: 600, m: 0 }}>Confirm Post-Quantum Upgrade</Typography>
                <WrfInput
                  ref={passwordRef}
                  type="password"
                  label="Wallet password"
                  autoComplete="current-password"
                  disabled={busy}
                />
                <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                  <WrfButton variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(false)}>
                    Cancel
                  </WrfButton>
                  <WrfButton
                    variant="primary"
                    size="sm"
                    loading={busy}
                    disabled={busy || !acksGiven}
                    data-testid="pq-upgrade-submit"
                    type="submit"
                  >
                    Sign &amp; Upgrade
                  </WrfButton>
                </Box>
              </Box>
            ) : (
              <Box>
                <WrfButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setError('');
                    setConfirming(true);
                  }}
                >
                  Upgrade to Post-Quantum (ML-DSA-65)
                </WrfButton>
              </Box>
            )}
          </>
        )}
      </Box>
    </WrfCard>
  );
}
