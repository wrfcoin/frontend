import React, { useCallback, useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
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

export const PQ_UPGRADE_WARNING =
  'Upgrading derives a FIPS 204 ML-DSA-65 post-quantum key from your existing 12-word recovery phrase — your address and backup phrase stay the same. Once active on-chain, classical Ed25519-only signatures are permanently disabled for this address and any existing device session keys are revoked.';

const mono = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const bodySx = { color: palette.text.secondary, fontSize: '0.875rem', m: 0 } as const;

export default function PostQuantumCard({ ownerAddress }: { ownerAddress: string | null }) {
  const [status, setStatus] = useState<TaggedKeyStatus | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [txHash, setTxHash] = useState('');
  const [error, setError] = useState('');
  const passwordRef = useRef<HTMLInputElement>(null);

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

  if (!ownerAddress || !status || (!status.feature_active_at_next_height && !status.upgraded)) {
    return null;
  }

  const runUpgrade = async () => {
    const pw = passwordRef.current?.value ?? '';
    if (!pw || busy) return;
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
            {txHash && (
              <WrfAlert severity="success">
                Post-quantum upgrade submitted (tx {txHash.slice(0, 12)}…). It takes effect once included in the next
                block.
              </WrfAlert>
            )}
            {error && <WrfAlert severity="error">{error}</WrfAlert>}
            {confirming ? (
              <Box
                data-testid="pq-upgrade-confirm"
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
                  <WrfButton variant="primary" size="sm" loading={busy} disabled={busy} onClick={() => void runUpgrade()}>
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
