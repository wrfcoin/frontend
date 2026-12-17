import { useEffect, useRef, useState } from 'react';
import { series } from '../data/forecastComparison/validate';

const top = 26;
const height = 142;
const strokes = ['', '4 5', '10 4', ''];
const tick = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6, useGrouping: false });

function Point({ x, y, i }) {
  if (i === 0) return <circle cx={x} cy={y} r="6" fill="none" stroke="currentColor" strokeWidth="2" />;
  if (i === 1) return <rect x={x - 4} y={y - 4} width="8" height="8" />;
  if (i === 2) return <path d={`M${x},${y - 6}l5,10h-10Z`} />;
  return <circle cx={x} cy={y} r="3" />;
}

export default function ComparisonChart({ rows, title, unit, index, onSelect }) {
  const svg = useRef(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    if (!globalThis.ResizeObserver) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(210, entry.contentRect.width)));
    observer.observe(svg.current);
    return () => observer.disconnect();
  }, []);
  const times = rows.map(row => Date.parse(row.target_utc));
  const values = rows.map(series);
  const available = values.flat().filter(n => n !== null);
  const circular = unit === 'deg';
  const min = circular ? 0 : Math.min(...available);
  const max = circular ? 360 : Math.max(...available);
  const ticks = min === max ? [min] : Array.from({ length: 5 }, (_, i) => min + (max - min) * i / 4);
  const left = Math.max(48, ...ticks.map(n => tick.format(n).length * 7 + 16));
  const span = width - left - 30;
  const x = i => left + span * (times.length === 1 ? 0.5 : (times[i] - times[0]) / (times.at(-1) - times[0]));
  const y = n => top + height * (max === min ? 0.5 : (max - n) / (max - min));
  const labels = [0];
  for (let i = 1; i < times.length - 1; i++) {
    if (x(i) - x(labels.at(-1)) > 56 && x(times.length - 1) - x(i) > 56) labels.push(i);
  }
  if (times.length > 1) labels.push(times.length - 1);

  return (
    <figure>
      <figcaption>{title} · UTC</figcaption>
      <svg ref={svg} role="img" aria-label={title + '. Target values are also available in Table.'}
        width="100%" viewBox={`0 0 ${width} 217`}>
        {ticks.map((n, i) => (
          <g key={i}>
            <text x={left - 11} y={y(n) + 4} textAnchor="end">{tick.format(n)}</text>
            <line x1={left} x2={width - 20} y1={y(n)} y2={y(n)} stroke="var(--fc-border)" />
          </g>
        ))}
        {labels.map(i => (
          <text key={i} textAnchor="middle" x={x(i)} y="192">
            {rows[i].target_utc.slice(5, 10)}<tspan x={x(i)} dy="15">{rows[i].target_utc.slice(11, 16)}</tspan>
          </text>
        ))}
        <line x1={x(index)} x2={x(index)} y1="20" y2="179" stroke="currentColor" strokeDasharray="2 4" />
        {labels.map(i => rows[i].status !== 'matched' && (
          <text key={i} textAnchor="middle" x={x(i)} y="14" fill="var(--fc-warning-light)">
            {rows[i].status[0].toUpperCase() + rows[i].status.slice(1)}
          </text>
        ))}
        {[0, 1, 2, 3].map(i => (
          <g key={i} className={`cmp-series-${i}`} fill="currentColor">
            {/* Break lines at excluded targets and across north. */}
            <path fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={strokes[i]}
              d={values.map((row, j) => {
                const n = row[i];
                if (n === null) return '';
                const prev = values[j - 1]?.[i];
                const connect = prev != null && (!circular || Math.abs(prev - n) < 180);
                return `${connect ? 'L' : 'M'}${x(j)},${y(n)}`;
              }).join(' ')} />
            {values.map((row, j) => row[i] !== null && <Point key={j} i={i} x={x(j)} y={y(row[i])} />)}
          </g>
        ))}
        {rows.map((row, i) => {
          const start = i === 0 ? 0 : (x(i - 1) + x(i)) / 2;
          const end = i === rows.length - 1 ? width : (x(i) + x(i + 1)) / 2;
          return <rect key={row.target_utc} x={start} width={end - start} height="217" fill="transparent"
            onClick={() => onSelect(i)} style={{ cursor: 'pointer' }} />;
        })}
      </svg>
    </figure>
  );
}
