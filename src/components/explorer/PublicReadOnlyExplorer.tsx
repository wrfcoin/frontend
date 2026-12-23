import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CheckIcon from '@mui/icons-material/Check';
import LinkIcon from '@mui/icons-material/Link';
import RefreshIcon from '@mui/icons-material/Refresh';
import { WrfCard } from '../DesignSystem/WrfCard';
import { WrfTooltip } from '../DesignSystem/WrfTooltip';
import { WrfBadge } from '../DesignSystem/WrfBadge';
import { WrfButton } from '../DesignSystem/WrfButton';
import { WrfEmptyState } from '../DesignSystem/WrfEmptyState';
import { WrfSkeleton } from '../DesignSystem/WrfSkeleton';
import { palette, borderRadiusScale } from '../DesignSystem/tokens';
import { publicReadonlyApi } from '../../config/publicReadonlyApi';
import { NETWORK_NAME, WRFCOIN_CHAIN_ID } from '../../config/network';
import { resolvePublicSearch } from '../../services/publicSearch';
import BlockTrain from '../weatherStory/BlockTrain';
import ExploreSearch from './ExploreSearch';

/**
 * The public block explorer (/explore; /explorer redirects here).
 *
 * One read of the 25 most recent blocks from the public edge, shown as
 * rows: a link to the block, transaction count, local time, and its hash and
 * link to copy. Nothing here is fabricated: a
 * field the API did not send renders as "unavailable". Above the blocks,
 * one search box (ExploreSearch) opens a transaction, an address or a block.
 */

type BlockRow = Record<string, unknown>;

export interface ExplorerBlock {
  height: number | null;
  hash: string | null;
  previousHash: string | null;
  timestamp: string | number | null;
  transactions: number | null;
  producer?: string;
}

export function extractRows(payload: unknown): BlockRow[] {
  if (Array.isArray(payload)) return payload as BlockRow[];
  if (!payload || typeof payload !== 'object') return [];
  const body = payload as Record<string, unknown>;
  for (const key of ['blocks', 'data', 'items']) {
    if (Array.isArray(body[key])) return body[key] as BlockRow[];
  }
  return [];
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Normalises one backend block row; unknown fields become null, never a guess. */
export function toExplorerBlock(row: BlockRow): ExplorerBlock {
  const timestamp = row.timestamp;
  const producer = asString(row.producer)?.trim();
  return {
    ...(producer ? { producer } : {}),
    height: asNumber(row.height ?? row.number ?? row.blockNumber),
    hash: asString(row.hash ?? row.blockHash),
    previousHash: asString(row.previousHash ?? row.prev_block_hash ?? row.parentHash),
    timestamp: typeof timestamp === 'string' || typeof timestamp === 'number' ? timestamp : null,
    transactions: asNumber(row.transactions ?? row.tx_count ?? row.txCount ?? row.transactionCount),
  };
}

/** core4 emits RFC3339 strings; accept epoch seconds/millis too. */
export function parseBlockDate(timestamp: string | number | null): Date | null {
  if (timestamp === null) return null;
  const millis = typeof timestamp === 'number' ? (timestamp < 1e12 ? timestamp * 1000 : timestamp) : Date.parse(timestamp);
  if (!Number.isFinite(millis)) return null;
  const date = new Date(millis);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function shortHash(hash: string | null): string {
  if (!hash) return 'unavailable';
  const bare = hash.startsWith('0x') ? hash.slice(2) : hash;
  if (bare.length <= 16) return hash;
  return `${hash.startsWith('0x') ? '0x' : ''}${bare.slice(0, 8)}…${bare.slice(-6)}`;
}

/** "just now", "4 min ago", "2 h ago", "3 d ago"; null when unknown. */
export function relativeTime(date: Date | null, now: number = Date.now()): string | null {
  if (!date) return null;
  const seconds = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

const localTime = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
});

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Clipboard access denied: the full hash stays in the tooltip/title.
  }
  return false;
}

const CopyButton: React.FC<{ text: string; label: string; icon?: React.ReactNode }> = ({ text, label, icon }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <WrfTooltip title={copied ? 'Copied' : label}>
      <IconButton
        size="small"
        aria-label={copied ? 'Copied' : label}
        onClick={async () => {
          if (await copyText(text)) setCopied(true);
        }}
        sx={{ color: copied ? palette.success.main : palette.text.secondary }}
      >
        {copied ? <CheckIcon fontSize="small" /> : icon ?? <ContentCopyIcon fontSize="small" />}
      </IconButton>
    </WrfTooltip>
  );
};

const mono = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

/** One recent block: a link to its page, then what the list knows about it. */
interface RecentBlockProps {
  block: ExplorerBlock;
  now?: number;
  inspection?: { selected: boolean; inspect: () => void; warning: string | null } | null;
}

export const RecentBlock: React.FC<RecentBlockProps> = ({ block, now, inspection }) => {
  const date = parseBlockDate(block.timestamp);
  const relative = relativeTime(date, now);
  const path = block.height === null ? null : `/explore/block/${block.height}`;
  const name = `Block ${block.height === null ? 'unavailable' : block.height.toLocaleString()}`;
  return (
    <Box
      component="li"
      // Old links to /explore#block-N still find their row.
      id={block.height === null ? undefined : `block-${block.height}`}
      data-testid="explorer-block-row"
      sx={{
        scrollMarginTop: '5rem',
        backgroundColor: inspection?.selected ? 'var(--bt-highlight)' : undefined,
        display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', md: '150px 110px minmax(0, 1fr) auto' },
        alignItems: 'center', columnGap: 2, rowGap: 0.25, px: 2, py: 1.25, minWidth: 0,
        borderTop: `1px solid ${palette.background.row}`, '&:first-of-type': { borderTop: 0 },
      }}
    >
      <Typography component="h3" sx={{ m: 0, fontSize: '1rem', fontWeight: 700, color: palette.text.primary }}>
        {path ? <Box component={RouterLink} to={path} sx={{ color: palette.text.link }}>{name}</Box> : name}
      </Typography>
      <Box sx={{ justifySelf: { xs: 'end', md: 'start' } }}>
        <WrfBadge
          status={block.transactions !== null && block.transactions > 0 ? 'info' : 'neutral'}
          label={block.transactions === null ? 'txs unavailable' : `${block.transactions.toLocaleString()} ${block.transactions === 1 ? 'tx' : 'txs'}`}
        />
      </Box>
      <Typography component="span" sx={{ fontSize: '0.8125rem', color: palette.text.secondary }}>
        {date ? <time dateTime={date.toISOString()}>{localTime.format(date)} · {relative}</time> : 'time unavailable'}
      </Typography>
      <Box sx={{ display: 'flex', alignItems: 'center', justifySelf: 'end', gap: 0.75, minWidth: 0 }}>
        <Typography component="code" title={block.hash ?? undefined} sx={{ fontFamily: mono, fontSize: '0.75rem', color: palette.text.secondary, display: { xs: 'none', sm: 'inline' } }}>
          {block.hash ? shortHash(block.hash) : 'hash unavailable'}
        </Typography>
        {inspection && (
          <button type="button" className="bt-inspect" aria-label={`Inspect block ${block.height}`}
            aria-pressed={inspection.selected} onClick={inspection.inspect}>Inspect</button>
        )}
        {block.hash ? <CopyButton text={block.hash} label="Copy block hash" /> : null}
        {path ? <CopyButton text={`${window.location.origin}${path}`} label="Copy link to this block" icon={<LinkIcon fontSize="small" />} /> : null}
      </Box>
      {inspection?.warning && <span className="bt-warning" style={{ gridColumn: '1 / -1' }}>{inspection.warning}</span>}
    </Box>
  );
};

type LoadState = 'loading' | 'ready' | 'error';

/**
 * `?q=` is a search that /search could not resolve; `?address=` is the link in a payout notification. One that names
 * a transaction, an address or a block opens that page before any block is read.
 */
export default function PublicReadOnlyExplorer() {
  const [params] = useSearchParams();
  const query = params.get('q') ?? params.get('address');
  const result = query === null ? null : resolvePublicSearch(query);
  if (result?.kind === 'found') return <Navigate to={result.path} replace />;
  return <Explorer initialQuery={query} />;
}

function Explorer({ initialQuery }: { initialQuery: string | null }) {
  const { hash } = useLocation();
  const [blocks, setBlocks] = useState<ExplorerBlock[]>([]);
  const [state, setState] = useState<LoadState>('loading');
  const [reloadToken, setReloadToken] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const controller = new globalThis.AbortController();
    setState('loading');
    fetch(publicReadonlyApi.blocks, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`blocks request failed: ${response.status}`);
        return response.json();
      })
      .then(payload => {
        setBlocks(extractRows(payload).map(toExplorerBlock));
        setNow(Date.now());
        setState('ready');
      })
      .catch(requestError => {
        if (requestError?.name !== 'AbortError') setState('error');
      });
    return () => controller.abort();
  }, [reloadToken]);

  // The rows arrive after the browser has already attempted fragment navigation.
  const landed = React.useRef('');
  useEffect(() => {
    if (landed.current !== hash) landed.current = '';
    if (!/^#block-\d+$/.test(hash) || landed.current || state !== 'ready') return;
    const row = document.getElementById(hash.slice(1));
    if (!row) return;
    row.scrollIntoView?.({ block: 'start' });
    row.querySelector('a')?.focus({ preventScroll: true });
    landed.current = hash;
  }, [hash, state, blocks]);

  const refresh = useCallback(() => setReloadToken(token => token + 1), []);

  const latest = useMemo(
    () => blocks.reduce<ExplorerBlock | null>((best, block) => (block.height !== null && (best === null || best.height === null || block.height > best.height) ? block : best), null),
    [blocks],
  );
  const latestDate = parseBlockDate(latest?.timestamp ?? null);

  return (
    <Box
      data-testid="public-readonly-explorer"
      sx={{ maxWidth: 1200, mx: 'auto', px: { xs: 2, md: 3 }, pt: { xs: 2, md: 3 }, pb: 3 }}
    >
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 2, mb: 2 }}>
        <Typography variant="h4" component="h1" fontWeight={700} sx={{ m: 0 }}>Block Explorer</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.875rem' }}>
          {NETWORK_NAME}{WRFCOIN_CHAIN_ID && ` · Chain ${WRFCOIN_CHAIN_ID}`}
        </Typography>
      </Box>

      <ExploreSearch initialQuery={initialQuery} blocks={blocks} />

      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 1 }}>
        <Box>
          <Typography component="h2" sx={{ m: 0, fontSize: '1.125rem', fontWeight: 700 }}>Recent blocks</Typography>
          {state === 'ready' && latest?.height != null && (
            <Typography data-testid="explorer-latest" sx={{ fontSize: '0.8125rem', color: palette.text.secondary }}>
              Latest block {latest.height.toLocaleString()} · {relativeTime(latestDate, now) ?? 'time unavailable'}. Rows use local time. The train uses UTC.
            </Typography>
          )}
        </Box>
        <WrfButton variant="outline" size="sm" onClick={refresh} startIcon={<RefreshIcon fontSize="small" />} disabled={state === 'loading'}>
          Refresh
        </WrfButton>
      </Box>

      {state === 'loading' && blocks.length === 0 && (
        <Box aria-busy="true" aria-label="Loading blocks" role="status" data-testid="explorer-loading">
          <WrfSkeleton variant="rect" height={320} sx={{ borderRadius: `${borderRadiusScale.md}px` }} />
        </Box>
      )}

      {state === 'error' && (
        <WrfEmptyState
          variant="error"
          title="Live block data is unavailable"
          description={`The ${NETWORK_NAME} API did not answer. Try again in a moment.`}
          actionLabel="Try again"
          onAction={refresh}
        />
      )}

      {state === 'ready' && blocks.length === 0 && (
        <WrfEmptyState
          variant="no-data"
          title="No blocks were returned"
          description={`The ${NETWORK_NAME} API returned an empty list.`}
          actionLabel="Refresh"
          onAction={refresh}
        />
      )}

      {blocks.length > 0 && (
        <BlockTrain
          blocks={blocks}
          loading={state === 'loading'}
          error={state === 'error'}
          renderList={inspectionFor => (
            <WrfCard variant="outlined" noPadding sx={{ backgroundColor: palette.background.secondary, borderRadius: `${borderRadiusScale.md}px` }}>
              <Box component="ul" aria-label="Recent blocks" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {blocks.map((block, index) => (
                  <RecentBlock key={`${block.height ?? index}-${block.hash ?? index}`} block={block}
                    now={now} inspection={inspectionFor(block)} />
                ))}
              </Box>
            </WrfCard>
          )}
        />
      )}
    </Box>
  );
}
