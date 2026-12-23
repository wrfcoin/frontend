// What an axe-core run found, in words short enough to stand next to "ok". Moderate and minor findings do not fail the
// run, and a rule that crashed proves nothing about the page; neither may pass in silence.
const FAILS = ['critical', 'serious'];
const ORDER = [...FAILS, 'moderate', 'minor', 'unrated'];

/** Per capture: findings as { id, impact, count } (count = elements), and the rules that did not run. */
export function axeSummary({ violations = [], incomplete = [] } = {}) {
  return {
    findings: violations.map(v => ({ id: v.id, impact: v.impact ?? 'unrated', count: v.nodes.length }))
      .sort((a, b) => ORDER.indexOf(a.impact) - ORDER.indexOf(b.impact)),
    notRun: incomplete.filter(rule => rule.error).map(rule => rule.id),
  };
}

/** The findings that fail the run. */
export const axeProblems = ({ findings }) => findings.filter(f => FAILS.includes(f.impact)).map(f => `axe ${f.id}: ${f.count}`);

export function axeLine({ findings, notRun }) {
  const found = findings.map(f => `${f.impact} ${f.id}:${f.count}`).join(', ') || 'no findings';
  return notRun.length ? `${found}; did not run: ${notRun.join(', ')}` : found;
}

/** For the end of the run: one line per rule, with the captures it concerns. */
export function axeTotals(entries) {
  const rules = new Map();
  const add = (label, entry) => rules.set(label, [...(rules.get(label) ?? []), `${entry.name} ${entry.viewport}`]);
  for (const entry of entries) {
    if (!entry.axe) continue;
    for (const f of entry.axe.findings) add(`${f.impact} ${f.id}`, entry);
    for (const id of entry.axe.notRun) add(`did not run: ${id}`, entry);
  }
  const checked = entries.filter(entry => entry.axe).length;
  if (!rules.size) return [`accessibility: ${checked} captures checked, no findings`];
  return [`accessibility: ${checked} captures checked`, ...[...rules].map(([label, where]) => `  ${label}: ${where.length} (${[...new Set(where)].join(', ')})`)];
}
