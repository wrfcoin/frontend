// Read the WRFComp point comparison as supplied. Only the exporter selects
// matched cases and scores them. A single invalid slice rejects the file.
export const variables = {
  t2m: { name: 'Temperature · 2 m', unit: 'K' },
  td2m: { name: 'Dew point · 2 m', unit: 'K' },
  u10: { name: 'Eastward wind · 10 m', unit: 'm/s' },
  v10: { name: 'Northward wind · 10 m', unit: 'm/s' },
  speed10: { name: 'Wind speed · 10 m', unit: 'm/s' },
  direction10: { name: 'Wind direction · 10 m', unit: 'deg' },
  msl: { name: 'Mean sea-level pressure', unit: 'Pa' },
};

function exact(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

const pair = value => Array.isArray(value) && value.length === 2;
const count = n => Number.isSafeInteger(n) && n >= 0;
const numeric = n => Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER;
const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const evidence = item => exact(item, ['id', 'sha256']) && typeof item.id === 'string'
  && /^[a-z][a-z0-9_-]{0,31}$/.test(item.id) && digest(item.sha256);
const utc = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)
  && !value.startsWith('0000') && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value.replace('Z', '.000Z');

export const series = row => [row.observed, row.reference, ...row.forecasts];

function validCase(row, variable, lead) {
  if (!exact(row, ['airport', 'target_utc', 'cutoff_utc', 'status', 'observed', 'reference', 'forecasts'])
    || typeof row.airport !== 'string' || !/^[A-Z0-9]{4}$/.test(row.airport)
    || !utc(row.target_utc) || !utc(row.cutoff_utc) || row.cutoff_utc >= row.target_utc
    || Date.parse(row.target_utc) - Date.parse(row.cutoff_utc) >= lead * 3_600_000
    || !pair(row.forecasts)) return false;
  if (row.status !== 'matched') {
    return (['held', 'late', 'missing'].includes(row.status) || (variable === 'direction10' && row.status === 'calm'))
      && series(row).every(n => n === null);
  }
  return series(row).every(n => {
    if (!numeric(n)) return false;
    if (variable === 'direction10') return n >= 0 && n < 360;
    if (variable === 'msl') return n >= 85000 && n <= 109000;
    if (variable === 't2m' || variable === 'td2m') return n >= 193.15 && n <= 333.15;
    return n >= (variable === 'speed10' ? 0 : -90) && n <= 90;
  });
}

function validScore(score, { matched, reference_mae: baseline, variable }) {
  if (!exact(score, ['mae', 'bias', 'skill', 'wins', 'ties', 'losses'])) return false;
  const { mae, bias, skill, wins, ties, losses } = score;
  if (![wins, ties, losses].every(count) || wins + ties + losses !== matched) return false;
  if (!matched) return mae === null && bias === null && skill === null;
  if (!numeric(mae) || !numeric(bias) || mae < Math.abs(bias)
    || (variable === 'direction10' && mae > 180)) return false;
  if (baseline === 0) return skill === null && wins === 0;
  if (!numeric(skill) || skill > 1) return false;
  // Check the relationship between the three supplied metrics, allowing
  // independent six-decimal rounding. Never estimate skill from case rows.
  const tolerance = 0.00000051 * (1 + Math.abs(1 - skill) + baseline);
  return Math.abs(mae - (1 - skill) * baseline) <= tolerance;
}

function validSlice(slice) {
  if (!exact(slice, ['variable', 'unit', 'lead_hours', 'total', 'matched', 'reference_mae', 'scores', 'cases'])) return false;
  const { variable, unit, lead_hours: lead, total, matched, reference_mae: baseline, scores, cases } = slice;
  if (typeof variable !== 'string' || !Object.hasOwn(variables, variable) || variables[variable].unit !== unit
    || !count(lead) || lead < 1 || lead > 240 || !Array.isArray(cases) || cases.length !== total
    || !count(matched) || !pair(scores)) return false;
  if (matched ? !numeric(baseline) || baseline < 0 || (variable === 'direction10' && baseline > 180) : baseline !== null) return false;
  let previous = '';
  let reported = 0;
  for (const row of cases) {
    if (!validCase(row, variable, lead)) return false;
    const key = row.target_utc + row.airport;
    if (key <= previous) return false;
    previous = key;
    if (row.status === 'matched') reported++;
  }
  return reported === matched && scores.every(score => validScore(score, slice));
}

// A hold or late arrival applies to the whole case. A missing
// measurement can instead remove just one variable.
const sharedStatus = row => ['held', 'late'].includes(row.status) ? row.status : null;

function sameGrid(a, b) {
  return a.length === b.length && a.every((row, i) => row.airport === b[i].airport
    && row.target_utc === b[i].target_utc && row.cutoff_utc === b[i].cutoff_utc
    && sharedStatus(row) === sharedStatus(b[i]));
}

function validWind(group) {
  return group.speed10.every((speed, index) => {
    const direction = group.direction10[index];
    if (sharedStatus(speed)) return true;
    const u = group.u10[index];
    const v = group.v10[index];
    if (u.status === 'missing' || v.status === 'missing') {
      return speed.status === 'missing' && direction.status === 'missing';
    }
    if (speed.status !== 'matched') return false;
    const east = series(u);
    const north = series(v);
    const speeds = series(speed);
    if (speeds.some((n, i) => Math.abs(Math.hypot(east[i], north[i]) - n) > 0.000002)) return false;
    if (direction.status === 'calm') return speeds.includes(0);
    if (direction.status !== 'matched') return false;
    // Meteorological "from" direction. Check components rather than
    // subtracting two angles across north. Values are rounded independently.
    return series(direction).every((angle, i) => {
      const radians = angle * Math.PI / 180;
      const tolerance = 0.000002 + speeds[i] * 1e-8;
      return speeds[i] > 0 && Math.abs(east[i] + speeds[i] * Math.sin(radians)) <= tolerance
        && Math.abs(north[i] + speeds[i] * Math.cos(radians)) <= tolerance;
    });
  });
}

export function validComparison(data) {
  if (!exact(data, ['schema', 'source', 'manifest_sha256', 'truth', 'reference', 'methods', 'slices'])
    || data.schema !== 'wrfcomp-comparison-v1' || !['synthetic', 'offline'].includes(data.source)
    || !digest(data.manifest_sha256) || !pair(data.methods) || !Array.isArray(data.slices) || !data.slices.length) return false;
  const files = [data.truth, data.reference, ...data.methods];
  if (!files.every(evidence) || new Set(files.map(file => file.id)).size !== files.length) return false;

  const groups = new Map();
  const observations = new Map();
  for (const slice of data.slices) {
    if (!validSlice(slice)) return false;
    const group = groups.get(slice.lead_hours) ?? {};
    if (Object.hasOwn(group, slice.variable)) return false;
    for (const row of slice.cases) {
      if (row.status !== 'matched') continue;
      const key = slice.variable + row.airport + row.target_utc;
      if (observations.has(key) && observations.get(key) !== row.observed) return false;
      observations.set(key, row.observed);
    }
    group[slice.variable] = slice.cases;
    groups.set(slice.lead_hours, group);
  }
  for (const group of groups.values()) {
    if (!Object.keys(variables).every(key => group[key] && sameGrid(group.t2m, group[key])) || !validWind(group)) return false;
    for (const [i, dew] of group.td2m.entries()) {
      if (dew.status !== 'matched' || group.t2m[i].status !== 'matched') continue;
      const temperatures = series(group.t2m[i]);
      if (series(dew).some((n, j) => n > temperatures[j])) return false;
    }
  }
  return true;
}
