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
import { stationBound } from '../../services/stationBoundWallets';

export const PQ_UPGRADE_WARNING =
  'Upgrading derives a FIPS 204 ML-DSA-65 post-quantum key from your existing 12-word recovery phrase — your address and backup phrase stay the same. Once active on-chain, classical Ed25519-only signatures are permanently disabled for this address and any existing device session keys are revoked.';

/** Always shown before upgrading: station management with an upgraded account comes in a later release. */
export const PQ_STATION_NOTICE =
  'Station owners, please wait. Managing a weather station (transfer, relay key, recovery) with an upgraded account is coming in a later release. If this account owns a station, wait for that release before upgrading.';
/** Shown when this account is known to own a station. */
export const PQ_STATION_OWNER_TITLE = 'You own a station — please wait';
export const PQ_STATION_OWNER_NOTICE =
  'This account owns a weather station. Managing stations (transfer, relay key, recovery) with an upgraded account is coming in a later release, so we recommend waiting before you upgrade.';
/** Shown while the station check runs. */
export const PQ_STATION_CHECKING_NOTICE =
  'Checking whether this account owns a weather station. Station owners, please wait: managing stations with an upgraded account is coming in a later release.';
/** Shown when the station check could not finish or could not cover every station: the same extra confirmation applies. */
export const PQ_STATION_UNKNOWN_NOTICE =
  'We could not check whether this account owns a weather station. If it does, please wait: managing stations with an upgraded account is coming in a later release.';
export const PQ_STATION_CONFIRM_LABEL =
  'I understand that managing my station with an upgraded account is coming in a later release, and I still want to upgrade now.';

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
 * "my stations" list); anything else, including a check that is switched off, asks for the extra confirmation.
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
  const [stationAck, setStationAck] = useState(false);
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

  // Station check, only while an upgrade is on offer: this browser's station record, the phone station and,
  // with "my stations" on, every station the account owns. A read that fails counts as "could not check".
  useEffect(() => {
    if (!upgradeOffered) return undefined;
    let live = true;
    setStationCheck('checking');
    const local = stationBound(ownerAddress);
    if (local.bound) {
      setStationCheck('owns');
      return undefined;
    }
    const reads = [hasPhoneStation, hasServerStation].map(read => (read ? read() : Promise.resolve(false)));
    Promise.all(reads)
      .then(found => {
        if (!live) return;
        if (found.some(Boolean)) setStationCheck('owns');
        else setStationCheck(local.unreadable || !hasPhoneStation || !hasServerStation ? 'unknown' : 'none');
      })
      .catch(() => { if (live) setStationCheck('unknown'); });
    return () => { live = false; };
  }, [upgradeOffered, ownerAddress, hasPhoneStation, hasServerStation]);

  if (!ownerAddress || !status || (!status.feature_active_at_next_height && !status.upgraded)) {
    return null;
  }

  const needsStationAck = stationCheck !== 'none';
  const acksGiven = allowlistAck && nodeBondAck && (!needsStationAck || stationAck);
  const runUpgrade = async () => {
    const pw = passwordRef.current?.value ?? '';
    if (!pw || busy || !acksGiven) return;
    setBusy(true);
    setError('');
    try {
      const res = await submitTaggedKeyUpgrade(ownerAddress, pw);
      if (passwordRef.current) passwordRef.current.value = '';
      setTxHash(res.txHash);
      setConfirming(false);
      void load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to submit post-quantum upgrade.');
    } finally {
      if (passwordRef.current) passwordRef.current.value = '';
      setBusy(false);
    }
  };

  return (
    <WrfCard
      headerTitle="Post-Quantum Security"
      headerAction={
        <WrfButton variant="ghost" size="sm" onClick={() => void load()} startIcon={<RefreshIcon fontSize="small" />}>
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
                : 'Classical Ed25519 (Upgrade available)'
            }
          />
        </Box>

        {status.upgraded ? (
          <>
            <Typography sx={bodySx}>
              This wallet signs transfers with both Ed25519 and ML-DSA. Standalone classical signatures are
              permanently disabled on-chain.
            </Typography>
            {status.key_id && (
              <Typography sx={{ ...bodySx, fontFamily: mono, fontSize: '0.75rem', wordBreak: 'break-all' }}>
                Key ID: {status.key_id.slice(0, 16)}…{status.key_id.slice(-12)}
              </Typography>
            )}
          </>
        ) : (
          <>
            <Typography sx={bodySx}>{PQ_UPGRADE_WARNING}</Typography>
            {stationCheck === 'owns' ? (
              <WrfAlert severity="warning" title={PQ_STATION_OWNER_TITLE} data-testid="pq-station-owner-notice">
                {PQ_STATION_OWNER_NOTICE}
              </WrfAlert>
            ) : stationCheck === 'unknown' ? (
              <WrfAlert severity="warning" data-testid="pq-station-unknown-notice">{PQ_STATION_UNKNOWN_NOTICE}</WrfAlert>
            ) : stationCheck === 'checking' ? (
              <WrfAlert severity="warning" data-testid="pq-station-checking-notice">{PQ_STATION_CHECKING_NOTICE}</WrfAlert>
            ) : (
              <WrfAlert severity="info" data-testid="pq-station-notice">{PQ_STATION_NOTICE}</WrfAlert>
            )}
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
                {needsStationAck && (
                  <NoticeTick
                    checked={stationAck}
                    disabled={busy}
                    onChange={setStationAck}
                    label={PQ_STATION_CONFIRM_LABEL}
                    testId="pq-station-ack"
                  />
                )}
                <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                  <WrfButton variant="ghost" size="sm" disabled={busy} onClick={() => { setConfirming(false); setStationAck(false); }}>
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
