import { IS_MAINNET, NETWORK_NAME } from '../../config/network';
import React, { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import SearchIcon from '@mui/icons-material/Search';
import { WrfCard } from '../DesignSystem/WrfCard';
import { WrfInput } from '../DesignSystem/WrfInput';
import { WrfButton } from '../DesignSystem/WrfButton';
import { WrfSkeleton } from '../DesignSystem/WrfSkeleton';
import NotifyMe from './NotifyMe';
import { palette, borderRadiusScale } from '../DesignSystem/tokens';
import { formatBaseUnitsToWrf } from '../../services/apiClient/number';
import {
  lookupPublicAddress,
  normalizeLookupAddress,
  type PublicAddressBalance,
} from '../../services/publicAddressBalance';

/**
 * The address on /explore/address/:address: its balance and what it has earned in total. Node pay is credited
 * straight to the payout account with no transaction, so the block list never shows it; the earned total is where
 * it shows.
 */

type View =
  | { kind: 'loading' }
  | { kind: 'ready'; value: PublicAddressBalance }
  | { kind: 'off' }
  | { kind: 'busy' }
  | { kind: 'unavailable' };

const mono = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

/** "1,234.56789012 WRF" with all 8 decimals; null when the units are missing or malformed. */
export function wrfText(units: string | null): string | null {
  const text = units === null ? null : formatBaseUnitsToWrf(units, 8);
  return text === null ? null : `${text} WRF`;
}

const Amount: React.FC<{ label: string; units: string | null; note: string; testId: string }> = ({ label, units, note, testId }) => {
  const text = wrfText(units);
  return (
    <Box
      data-testid={testId}
      sx={{ p: 2, borderRadius: `${borderRadiusScale.md}px`, backgroundColor: palette.background.row, minWidth: 0 }}
    >
      <Typography component="h3" sx={{ m: 0, fontSize: '0.75rem', fontWeight: 600, color: palette.text.secondary, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        {label}
      </Typography>
      <Typography
        sx={{ mt: 0.5, fontSize: { xs: '1.25rem', sm: '1.5rem' }, fontWeight: 700, color: text ? palette.text.primary : palette.text.muted, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}
      >
        {text ?? 'Unavailable'}
      </Typography>
      <Typography sx={{ mt: 0.5, fontSize: '0.8125rem', color: palette.text.secondary }}>{note}</Typography>
    </Box>
  );
};

const Message: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <Box role="status" data-testid="address-lookup-message" sx={{ p: 2, borderRadius: `${borderRadiusScale.md}px`, backgroundColor: palette.background.row }}>
    <Typography component="h3" sx={{ m: 0, fontSize: '1rem', fontWeight: 700, color: palette.text.primary }}>{title}</Typography>
    <Typography sx={{ mt: 0.5, fontSize: '0.875rem', color: palette.text.secondary }}>{children}</Typography>
  </Box>
);

/**
 * One address and, below it, a box to open another. The address comes from the page's path and is the only one ever
 * shown, so the result, the browser's address and a copied link always name the same account.
 */
export default function AddressLookup({ address, onOpen }: { address: string; onOpen: (address: string) => void }) {
  const shown = normalizeLookupAddress(address);
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [input, setInput] = useState('');
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    if (!shown) return undefined;
    const controller = new globalThis.AbortController();
    setView({ kind: 'loading' });
    lookupPublicAddress(shown, controller.signal).then(
      result => {
        if (!controller.signal.aborted) setView(result.kind === 'ok' ? { kind: 'ready', value: result.value } : result);
      },
      error => {
        if (error?.name !== 'AbortError') setView({ kind: 'unavailable' });
      },
    );
    return () => controller.abort();
  }, [shown, attempt]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next = normalizeLookupAddress(input);
    setRefused(next === null);
    if (next === null) return;
    // The same address again: nothing to open, so read it once more.
    if (next === shown) setAttempt(n => n + 1);
    else onOpen(next);
    setInput('');
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shown ?? '');
      setCopied(true);
    } catch { /* clipboard refused: the full address is on the page */ }
  };
  const retry = <WrfButton variant="outline" size="sm" onClick={() => setAttempt(n => n + 1)} sx={{ mt: 1.5 }}>Try again</WrfButton>;

  return (
    <>
      <WrfCard
        variant="outlined"
        data-testid="address-lookup"
        sx={{ mb: 3, backgroundColor: palette.background.secondary, borderRadius: `${borderRadiusScale.md}px` }}
      >
        {shown === null ? (
          <Message title="Not an address">An address is 0x or wrf followed by 40 hex characters.</Message>
        ) : (
          <>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, mb: 2 }}>
              <Typography component="p" data-testid="address-lookup-address" sx={{ m: 0, flex: 1, minWidth: 0, fontFamily: mono, fontSize: '0.875rem', color: palette.text.primary, overflowWrap: 'anywhere' }}>
                {shown}
              </Typography>
              <WrfButton variant="outline" size="sm" aria-label={copied ? 'Address copied' : 'Copy address'} onClick={() => void copy()} sx={{ flexShrink: 0 }}>
                {copied ? 'Copied' : 'Copy'}
              </WrfButton>
            </Box>
            <Box aria-live="polite">
              {view.kind === 'loading' && (
                <Box role="status" aria-busy="true" aria-label="Looking up the address" sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' }, gap: 2 }}>
                  <WrfSkeleton variant="rect" height={96} sx={{ borderRadius: `${borderRadiusScale.md}px` }} />
                  <WrfSkeleton variant="rect" height={96} sx={{ borderRadius: `${borderRadiusScale.md}px` }} />
                </Box>
              )}

              {view.kind === 'ready' && (
                <Box data-testid="address-lookup-result">
                  <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' }, gap: 2 }}>
                    <Amount label="Balance" units={view.value.balanceUnits} note="Spendable now." testId="address-lookup-balance" />
                    <Amount
                      label="Earned in total"
                      units={view.value.earnedUnits}
                      note="Everything the chain has credited to this address, node pay included. Spending does not lower it."
                      testId="address-lookup-earned"
                    />
                  </Box>
                  <Typography sx={{ mt: 1.5, fontSize: '0.8125rem', color: palette.text.secondary }}>
                    {NETWORK_NAME} · As of block {view.value.height.toLocaleString()}.{!IS_MAINNET && ' Test coins have no value.'}
                  </Typography>
                  <NotifyMe address={view.value.address} />
                </Box>
              )}

              {view.kind === 'off' && (
                <Message title="Unavailable">Address lookups are switched off on this server right now.</Message>
              )}
              {view.kind === 'busy' && (
                <><Message title="Busy">Too many lookups right now. Please try again in a minute.</Message>{retry}</>
              )}
              {view.kind === 'unavailable' && (
                <><Message title="Unavailable">The {NETWORK_NAME} node did not answer. Please try again in a minute.</Message>{retry}</>
              )}
            </Box>
          </>
        )}
      </WrfCard>

      <Box
        component="form"
        role="search"
        aria-label="Look up another address"
        onSubmit={submit}
        noValidate
        sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, mb: 3 }}
      >
        <WrfInput
          label="Look up another address"
          value={input}
          onChange={event => { setInput(event.target.value); setRefused(false); }}
          error={refused}
          errorMessage="Enter 0x or wrf followed by 40 hex characters."
          autoComplete="off"
          spellCheck={false}
          slotProps={{ htmlInput: { 'data-testid': 'address-lookup-input', style: { fontFamily: mono } } }}
        />
        <WrfButton type="submit" variant="primary" size="md" startIcon={<SearchIcon fontSize="small" />} sx={{ flexShrink: 0, minHeight: 40 }}>
          Look up
        </WrfButton>
      </Box>
    </>
  );
}
