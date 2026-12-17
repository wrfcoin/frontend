// Consumer of the WRFComp public snapshot. Never use the browser clock to
// reclassify a round, or use catalog fields as destinations.
function exact(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function utc(value) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)
    && !value.startsWith('0000') && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString() === value.replace('Z', '.000Z');
}

const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

function validRound(round, asOf) {
  if (!exact(round, ['round_id', 'round_sha256', 'target_utc', 'deadline_utc', 'airport_count',
    'access', 'status', 'publication', 'report'])) return false;
  const { round_id: id, target_utc: target, deadline_utc: deadline, airport_count: count, report } = round;
  if (typeof id !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(id) || !digest(round.round_sha256)
    || !Number.isInteger(count) || count < 1 || count > 500 || round.access !== 'invitation-only'
    || !utc(target) || !target.endsWith(':00:00Z') || !utc(deadline)
    || Date.parse(target) - Date.parse(deadline) !== 6 * 3_600_000) return false;

  const intake = asOf < deadline ? 'accepting' : 'closed';
  if (round.status !== 'held' && round.status !== intake) return false;
  if (round.publication === 'withheld') return report === null;
  return round.publication === 'available' && round.status === 'closed'
    && exact(report, ['sha256', 'bytes', 'seal_sha256', 'truth_sha256'])
    && Number.isSafeInteger(report.bytes) && report.bytes > 0
    && digest(report.sha256) && digest(report.seal_sha256) && digest(report.truth_sha256);
}

export function validCatalog(value) {
  if (!exact(value, ['schema', 'source', 'as_of_utc', 'rounds'])
    || value.schema !== 'wrfcomp-catalog-v1' || !['synthetic', 'pilot'].includes(value.source)
    || !utc(value.as_of_utc) || !Array.isArray(value.rounds)) return false;
  const seen = new Set();
  let previous;
  for (const round of value.rounds) {
    if (!validRound(round, value.as_of_utc) || seen.has(round.round_id)) return false;
    if (previous && (previous.target_utc > round.target_utc
      || (previous.target_utc === round.target_utc && previous.round_id > round.round_id))) return false;
    seen.add(round.round_id);
    previous = round;
  }
  return true;
}
