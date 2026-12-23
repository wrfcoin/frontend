import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import SearchIcon from '@mui/icons-material/Search';
import { WrfInput } from '../DesignSystem/WrfInput';
import { WrfButton } from '../DesignSystem/WrfButton';
import { resolvePublicSearch, type KnownBlock, type PublicSearch } from '../../services/publicSearch';

const EXPLANATION: Record<Exclude<PublicSearch['kind'], 'found'>, string> = {
  empty: 'Enter a block number, a transaction hash or an address.',
  'block-too-large': 'That block number is too large (the most is 10 digits). Recent blocks are listed below.',
  unsupported: 'That is not a block number, a transaction hash (64 characters) or an address (0x or wrf, then 40 characters).',
};

/**
 * The search box above the blocks on /explore. A hit opens the page of that transaction, address or block; anything
 * else is explained here until the visitor edits it. `initialQuery` is a search that arrived in the address
 * (/search?q=… leads here) and had no hit; empty when an old /search link had none, which only focuses the box.
 */
export default function ExploreSearch({ initialQuery, blocks }: { initialQuery: string | null; blocks: readonly KnownBlock[] }) {
  const navigate = useNavigate();
  const box = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState(initialQuery ?? '');
  const [miss, setMiss] = useState<Exclude<PublicSearch['kind'], 'found'> | null>(() => {
    const result = initialQuery?.trim() ? resolvePublicSearch(initialQuery) : null;
    return result && result.kind !== 'found' ? result.kind : null;
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const result = resolvePublicSearch(input, blocks);
    if (result.kind === 'found') {
      navigate(result.path);
      return;
    }
    setMiss(result.kind);
    box.current?.focus();
  };

  return (
    <Box sx={{ mb: 2 }}>
      <Box
        component="form"
        role="search"
        aria-label="Search the explorer"
        onSubmit={submit}
        noValidate
        sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}
      >
        <WrfInput
          ref={box}
          label="Find a block, transaction or address"
          value={input}
          onChange={event => { setInput(event.target.value); setMiss(null); }}
          helperText="For example 44812"
          autoComplete="off"
          autoFocus={initialQuery !== null}
          spellCheck={false}
          // The whole label fits a 390 px phone.
          sx={{ '& .MuiInputLabel-root': { fontSize: { xs: '0.875rem', sm: '1rem' } } }}
          slotProps={{ htmlInput: { 'data-testid': 'explore-search-input' } }}
        />
        <WrfButton type="submit" variant="primary" size="md" aria-label="Search" sx={{ flexShrink: 0, minHeight: 40, minWidth: 48 }}>
          <SearchIcon fontSize="small" />
        </WrfButton>
      </Box>
      <Box aria-live="polite">
        {miss && <Alert severity="info" data-testid="explore-search-message" sx={{ mt: 1 }}>{EXPLANATION[miss]}</Alert>}
      </Box>
    </Box>
  );
}
