// Only the public WRFComp summary is displayable. Check shape and availability,
// never reconstruct scores, points, identities or evidence from other rows.
const record = fields => value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === Object.keys(fields).length
  && Object.entries(fields).every(([key, valid]) => Object.hasOwn(value, key) && valid(value[key]));
const optional = valid => value => value === null || valid(value);
const label = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 128
  && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value);
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const absoluteError = value => Number.isFinite(value) && value >= 0;
const absent = value => value === null;
const hour = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:00:00Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value.replace('Z', '.000Z');

function rows(valid, key) {
  return list => Array.isArray(list) && list.every(valid) && new Set(list.map(key)).size === list.length;
}

const method = record({ name: label, release: label, sha256: digest });
const awards = record({ best: count, individual: count, contribution: count });
const metricFields = record({
  matched_cases: n => count(n) && n > 0,
  mae_c: absoluteError, bias_c: Number.isFinite, baseline_mae_c: absoluteError,
  skill: optional(Number.isFinite), points: awards,
});

const metrics = value => metricFields(value) && (value.baseline_mae_c === 0) === (value.skill === null);

function entry(status) {
  return row => {
    const missed = row?.status === 'missed';
    return record({
      alias: label,
      status: value => missed || value === status,
      person: missed ? absent : optional(label),
      method: missed ? absent : optional(method),
      manual_edit: missed ? absent : optional(value => typeof value === 'boolean'),
      metrics: !missed && status === 'scored' ? metrics : absent,
    })(row);
  };
}

function round(row) {
  const held = row?.status === 'held';
  return record({
    round_id: label, target_utc: hour,
    deadline_utc: value => hour(value) && Date.parse(row.target_utc) - Date.parse(value) === 6 * 3_600_000,
    round_sha256: digest, seal_sha256: digest,
    status: value => value === 'scored' || value === 'held',
    reason: held ? label : absent,
    truth_sha256: held ? absent : digest,
    unallocated: held ? absent : awards,
    entries: rows(entry(row?.status), item => item.alias),
  })(row);
}

const summary = attribution => row => record({
  ...attribution, scored: count, held: count, metrics: row?.scored ? metrics : absent,
})(row);

const publicSummary = record({
  schema: value => value === 'wrfcomp-accuracy-v1',
  source: value => value === 'synthetic' || value === 'pilot',
  units: value => value === 'simulated points',
  manifest_sha256: digest,
  rounds: rows(round, row => row.round_id),
  people: rows(summary({ person: label }), row => row.person),
  methods: rows(summary({ method }), row => row.method.sha256),
});

export function validReport(report) {
  if (!publicSummary(report)) return false;
  const { rounds, people, methods } = report;
  if (rounds.some((r, i) => i > 0 && r.target_utc < rounds[i - 1].target_utc)) return false;
  const scored = rounds.filter(r => r.status === 'scored').length;
  const held = rounds.length - scored;
  const withinCoverage = row => row.scored <= scored && row.held <= held;
  return people.every(withinCoverage) && methods.every(withinCoverage);
}
