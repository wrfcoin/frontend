import { useEffect, useMemo, useRef, useState } from 'react';
import { useIsDarkTheme } from '../../theme/ThemeProvider';
import { useScene } from './useScene';
import SceneSurface from './SceneSurface';
import { arrivalCount, normalizeBlocks } from './trainModel';
import './blockTrain.css';

const linkText = {
  linked: 'Previous hash matches',
  gap: 'Gap in history',
  mismatch: 'Parent hash mismatch',
  unknown: 'Link unconfirmed',
};
const shortHash = (key) => key.slice(0, 7) + '…' + key.slice(-6);

function describe(rows, loading, error, stale, omitted, arrivals) {
  if (!rows.length) {
    if (loading) return 'Loading blocks…';
    if (error || omitted) return 'Block data unavailable.';
    return 'No blocks returned.';
  }
  const notes = [];
  if (error) notes.push('Refresh unavailable. Showing the last snapshot.');
  else if (loading) notes.push('Refreshing the last snapshot…');
  else if (stale) notes.push('Old data. Showing the last snapshot.');
  else if (arrivals) notes.push(arrivals === 1 ? 'One new block.' : arrivals + ' new blocks.');
  if (omitted) notes.push('Incomplete or duplicate rows omitted.');
  if (rows.some((b) => b.link === 'gap')) notes.push('A gap in this block list.');
  if (rows.some((b) => b.link === 'mismatch')) notes.push('Parent hash mismatch.');
  if (rows.some((b) => b.lateSeconds)) notes.push('Long interval between blocks.');
  return notes.join(' ');
}

function transactionCount(block) {
  return block.transactions == null
    ? 'Count unavailable'
    : block.transactions + (block.transactions === 1 ? ' transaction' : ' transactions');
}

function BlockTime({ block }) {
  return block.timestamp ? (
    <time dateTime={block.timestamp}>
      {block.timestamp.slice(0, 10)} {block.timestamp.slice(11, 19)} UTC
    </time>
  ) : (
    <span>Time unavailable</span>
  );
}

/**
 * The parent owns the authoritative snapshot. Only the illustration assets are
 * loaded here. onSelect receives the original row, including any extra fields.
 * @typedef {{height:number|null, hash:string|null, previousHash?:string|null, timestamp:string|number|null, transactions:number|null, producer?:string|null}} TrainBlock
 * @typedef {{selected:boolean, inspect:()=>void, warning:string|null}} Inspection
 * @typedef {(inspectionFor:(block:TrainBlock)=>Inspection|null)=>import('react').ReactNode} RowList
 * @param {{renderList?:RowList, blocks:readonly TrainBlock[], loading?:boolean, error?:boolean, stale?:boolean, onSelect?:(block:TrainBlock)=>void, load?:Function}} props
 */
export default function BlockTrain({
  blocks,
  loading = false,
  error = false,
  stale = false,
  onSelect,
  load,
  renderList,
}) {
  const theme = useIsDarkTheme() ? 'dark' : 'light';
  const rows = useMemo(() => normalizeBlocks(blocks), [blocks]);
  const [selectedKey, setSelectedKey] = useState(null);
  const selected = rows.find((b) => b.key === selectedKey);
  const index = selected ? rows.indexOf(selected) : rows.length - 1;
  // Refresh keeps the last snapshot in view so a successful extension can animate.
  const frozen = !!(error || stale);
  const previous = useRef([]);
  const [arrivals, setArrivals] = useState(0);
  useEffect(() => {
    if (loading && !frozen) return;
    setArrivals(frozen ? 0 : arrivalCount(previous.current, rows));
    previous.current = frozen ? [] : rows;
  }, [rows, frozen, loading]);
  useEffect(() => {
    if (selectedKey && !selected) setSelectedKey(null);
  }, [selectedKey, selected]);
  const state = useMemo(
    () => ({ theme, blocks: rows, selectedHash: selected?.hash ?? null, open: !!selected, stale: frozen }),
    [theme, rows, selected, frozen],
  );
  function select(key) {
    const row = rows.find((b) => b.key === key);
    if (!row) return;
    setSelectedKey(row.key);
    onSelect?.(row.source);
  }
  function inspectionFor(block) {
    const row = rows.find((b) => b.source === block);
    if (!row) return null;
    const warning = row.lateSeconds
      ? 'Late · ' + row.lateSeconds + ' s since previous'
      : row.link === 'gap' || row.link === 'mismatch'
        ? linkText[row.link]
        : null;
    return { selected: row.key === selectedKey, inspect: () => select(row.key), warning };
  }
  const enabled = rows.length > 0 && !frozen;
  const { canvas, status, playing, setPlaying } = useScene({
    name: 'train',
    state,
    load,
    enabled,
    onSelect: select,
  });
  const message = describe(rows, loading, error, stale, blocks.length !== rows.length, arrivals);
  return (
    <section className="block-train" aria-label="Block train" data-tone={theme}>
      <div className="bt-stage" data-ready={status === 'ready' && rows.length > 0}>
        <div className="bt-sun" />
        <SceneSurface canvas={canvas} poster="/scenes/train/neutral-" theme={theme} />
        <p role="status">
          {message || (renderList && status === 'ready' ? 'Select a wagon to inspect' : 'Latest block ' + rows.at(-1).height)}
        </p>
        {enabled && status !== 'still' && (
          <button
            type="button"
            className="bt-play"
            onClick={() => setPlaying(!playing)}
            aria-label={playing ? 'Pause train animation' : 'Play train animation'}
          >
            {playing ? 'Ⅱ' : '▶'}
          </button>
        )}
      </div>
      {rows.length > 0 && (
        <>
          <div className="bt-browse">
            <button
              type="button"
              aria-label="Earlier block"
              disabled={index <= 0}
              onClick={() => select(rows[index - 1].key)}
            >
              ←
            </button>
            <span>#{rows[index].height}</span>
            <input
              type="range"
              aria-label="Browse blocks by height"
              aria-valuetext={'Block ' + rows[index].height}
              min={0}
              max={rows.length - 1}
              value={index}
              disabled={rows.length === 1}
              onChange={(e) => select(rows[Number(e.target.value)].key)}
            />
            <button
              type="button"
              aria-label="Later block"
              disabled={index === rows.length - 1}
              onClick={() => select(rows[index + 1].key)}
            >
              →
            </button>
            <button type="button" disabled={!selected} onClick={() => setSelectedKey(null)}>
              Latest
            </button>
          </div>
          {!renderList && (
            <p className="bt-legend">
              Select a block to inspect it. Gold links show matching parent hashes. “Late” marks more than 154
              seconds between linked blocks.
            </p>
          )}
          {selected && (
            <div className="bt-info">
              <button type="button" onClick={() => setSelectedKey(null)}>
                Close details
              </button>
              <h3>Block {selected.height}</h3>
              <dl>
                <dt>Time</dt>
                <dd>
                  <BlockTime block={selected} />
                </dd>
                <dt>Transactions</dt>
                <dd>{transactionCount(selected)}</dd>
                <dt>Hash</dt>
                <dd>{selected.hash}</dd>
                <dt>Previous hash</dt>
                <dd>{selected.previousHash ?? 'Unavailable'}</dd>
                <dt>Producer</dt>
                <dd>{selected.producer ?? 'Unavailable'}</dd>
              </dl>
              <strong>{linkText[selected.link]}</strong>
            </div>
          )}
        </>
      )}
      {renderList
        ? renderList(inspectionFor)
        : rows.length > 0 && (
          <ol className="bt-rows" aria-label="Recent blocks">
            {rows
              .slice()
              .reverse()
              .map((b) => (
                <li key={b.key}>
                  <button type="button" aria-pressed={b.key === selectedKey} onClick={() => select(b.key)}>
                    <strong>Block {b.height}</strong>
                    <span>{transactionCount(b)}</span>
                    <BlockTime block={b} />
                    <span className="bt-producer">{b.producer || 'Producer unavailable'}</span>
                    <code title={b.hash}>{shortHash(b.key)}</code>
                    <span className="bt-link" data-link={b.link}>
                      {linkText[b.link]}
                      {b.lateSeconds ? ' · Late · ' + b.lateSeconds + ' s since previous' : ''}
                    </span>
                  </button>
                </li>
              ))}
          </ol>
        )}
      {renderList && rows.length > 0 && (
        <p className="bt-legend">
          Gold links show matching parent hashes. Late means more than 154 seconds between linked blocks. Wagon
          times are UTC.
        </p>
      )}
    </section>
  );
}
