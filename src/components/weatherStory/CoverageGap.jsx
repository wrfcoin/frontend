import { useMemo, useRef, useState } from 'react';
import { useIsDarkTheme } from '../../theme/ThemeProvider';
import { withOneMore } from '../PoP/ScarcityRulePanel';
import { useScene } from './useScene';
import SceneSurface from './SceneSurface';
import './fieldScene.css';
import './coverageGap.css';

// A schematic, not a geospatial projection. Never pass positions or station
// objects to the renderer. An omitted count is not evidence of an empty cell.
const placement = [4, 1, 3, 5, 7, 0, 2, 6, 8];
const stations = (n) => n + ' station' + (n === 1 ? '' : 's');
const isMultiplier = (n) => Number.isFinite(n) && n >= 1 && n <= 2;
const factor = (n) => (isMultiplier(n) ? n + '×' : 'Unavailable');
const valid = (n) => Number.isSafeInteger(n) && n >= 0;

function projection(rule, after) {
  if (
    !rule ||
    typeof rule.active !== 'boolean' ||
    rule.baselineMultiplier !== 1 ||
    !valid(rule.minStationDensity) ||
    !isMultiplier(rule.desertBonusMultiplier)
  )
    return null;
  return rule.active ? withOneMore(rule, after - 1) : rule.baselineMultiplier;
}

// Project the centers of the numbered controls into the same 1.2 aspect ratio
// as the orthographic camera. Both buttons and drag work without WebGL.
const dist = Math.hypot(8, 16),
  cos = 16 / dist,
  sin = 8 / dist,
  tilt = Math.hypot(dist, 13.9);
const slope = 13.9 / tilt,
  vertical = dist / tilt;
function labelPosition(i) {
  const x = ((i % 3) - 1) * 2.74,
    z = (Math.floor(i / 3) - 1) * 2.74 + 0.9;
  return {
    left: 50 + (100 * (x * cos - z * sin)) / 12.1 + '%',
    top: 50 + (120 * (slope * (x * sin + z * cos) - 0.08 * vertical)) / 12.1 + '%',
  };
}
function tileAt(e, rect) {
  const u = ((e.clientX - rect.left) / rect.width - 0.5) * 12.1;
  const v = ((((e.clientY - rect.top) / rect.height - 0.5) * 12.1) / 1.2 - 0.1 * vertical) / slope;
  const col = Math.round((u * cos + v * sin) / 2.74) + 1,
    row = Math.round((v * cos - u * sin) / 2.74) + 1;
  return col >= 0 && row >= 0 && col < 3 && row < 3 ? row * 3 + col : -1;
}
function Grid({ cells, rule }) {
  const theme = useIsDarkTheme() ? 'dark' : 'light';
  const first = placement.find((i) => cells[i]);
  const [selected, setSelected] = useState(first);
  const [edits, setEdits] = useState([]);
  const [drag, setDrag] = useState(null);
  const pointer = useRef(null);
  const counts = useMemo(
    () => cells.map((cell, i) => (cell ? cell.stationCount + edits.filter((k) => k === i).length : null)),
    [cells, edits],
  );
  const state = useMemo(() => ({ theme, counts, selected }), [theme, counts, selected]);
  const { canvas, status, playing, setPlaying } = useScene({ name: 'gap', state, onSelect: choose });
  const current = cells[selected],
    count = counts[selected],
    added = count - current.stationCount,
    next = added ? count : count + 1;
  const bonus = valid(next) ? projection(rule, next) : null;
  function choose(i) {
    if (cells[i]) setSelected(i);
  }
  function place(i) {
    if (!cells[i] || !valid(counts[i] + 1)) return;
    setSelected(i);
    setEdits((old) => [...old, i]);
  }
  function begin(e) {
    if (!e.isPrimary || e.button !== 0) return;
    pointer.current = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    const start = pointer.current;
    if (!start || start.id !== e.pointerId || Math.hypot(e.clientX - start.x, e.clientY - start.y) < 7) return;
    start.moved = true;
    setDrag({ x: e.clientX, y: e.clientY, index: tileAt(e, canvas.current.getBoundingClientRect()) });
  }
  function finish(e) {
    const start = pointer.current;
    if (!start || start.id !== e.pointerId) return;
    if (start.moved && e.type === 'pointerup') place(tileAt(e, canvas.current.getBoundingClientRect()));
    setDrag(null);
  }
  return (
    <section className="field-scene coverage-gap" data-tone={theme} aria-label="Coverage gap">
      <div className="field-copy">
        <h2>
          Fill <em>the gap.</em>
        </h2>
        <p>Pick a numbered tile. Add a station or drag the button onto a tile to see what would change.</p>
        <p role="status">
          Tile {placement.indexOf(selected) + 1} · {stations(count)}{' '}
          {count !== current.stationCount ? 'in preview · ' + factor(bonus) : 'registered'}
        </p>
        <dl className="field-values">
          <div>
            <dt>Registered</dt>
            <dd>{stations(current.stationCount)}</dd>
            <dd>{current.stationCount === 0 ? 'None yet' : factor(current.rewardMultiplier)}</dd>
          </div>
          <div>
            <dt>{added ? 'After adding ' + added : 'With one more'}</dt>
            <dd>{valid(next) ? stations(next) : 'Unavailable'}</dd>
            <dd>{valid(next) ? factor(bonus) : 'Unavailable'}</dd>
          </div>
        </dl>
        <p className="field-note">
          {bonus === null
            ? 'Coverage rule unavailable. Only counts can be projected.'
            : !rule.active
              ? 'The bonus is inactive.'
              : 'Each added station counts toward the threshold of ' +
                rule.minStationDensity +
                '. At or above it, the coverage multiplier is ' +
                factor(rule.baselineMultiplier) +
                '.'}
        </p>
        <div className="cg-actions">
          <button
            type="button"
            className="cg-add"
            disabled={!valid(count + 1)}
            onPointerDown={begin}
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={finish}
            onLostPointerCapture={finish}
            onClick={(e) => {
              if (!e.detail || !pointer.current?.moved) place(selected);
            }}
          >
            Add a station
          </button>
          <button
            type="button"
            disabled={!edits.length}
            onClick={() => {
              setSelected(edits.at(-1));
              setEdits(edits.slice(0, -1));
            }}
          >
            Undo
          </button>
          <button
            type="button"
            disabled={!edits.length && selected === first}
            onClick={() => {
              setEdits([]);
              setSelected(first);
            }}
          >
            Reset
          </button>
        </div>
        <p className="field-note">This preview does not register a station or guarantee payment.</p>
      </div>
      <div className="field-art cg-art" data-ready={status === 'ready'}>
        <div className="field-shadow" />
        <SceneSurface canvas={canvas} poster="/scenes/gap/neutral-" theme={theme} />
        <div role="group" aria-label="Coverage tiles">
          {placement.map(
            (i, j) =>
              cells[i] && (
                <button
                  type="button"
                  key={i}
                  aria-label={'Tile ' + (j + 1) + ', ' + stations(counts[i])}
                  className="cg-marker"
                  style={labelPosition(i)}
                  aria-pressed={selected === i}
                  data-target={drag?.index === i}
                  onClick={() => choose(i)}
                >
                  {counts[i]}
                </button>
              ),
          )}
        </div>
        {status !== 'still' && (
          <button
            type="button"
            className="field-motion"
            aria-label={playing ? 'Pause animation' : 'Play animation'}
            onClick={() => setPlaying(!playing)}
          >
            {playing ? 'Ⅱ' : '▶'}
          </button>
        )}
        <span className="cg-caption">Illustration · Counts only · Up to three icons per tile</span>
      </div>
      {drag && (
        <span aria-hidden="true" className="cg-ghost" style={{ left: drag.x, top: drag.y }}>
          + Station
        </span>
      )}
    </section>
  );
}

/**
 * Anonymous aggregate counts only, up to nine cells. Supply an explicit zero
 * for an empty or hypothetical cell. Null/unknown cells stay unselectable.
 * @param {{cells:ReadonlyArray<{stationCount:number,rewardMultiplier?:number|null}|null>,rule:import('../../hooks/useScarcityRule').ScarcityRule|null,loading?:boolean,error?:boolean}} props
 */
export default function CoverageGap({ cells, rule, loading = false, error = false }) {
  const tiles = useMemo(() => {
    const grid = Array(9).fill(null);
    cells?.slice(0, 9).forEach((c, i) => {
      if (valid(c?.stationCount))
        grid[placement[i]] = {
          stationCount: c.stationCount,
          rewardMultiplier: isMultiplier(c.rewardMultiplier) ? c.rewardMultiplier : null,
        };
    });
    return grid;
  }, [cells]);
  if (loading || error || !tiles.some(Boolean))
    return <p role="status">{loading ? 'Loading coverage…' : 'Coverage counts unavailable.'}</p>;
  return <Grid key={JSON.stringify(tiles)} cells={tiles} rule={rule} />;
}
