import assert from 'node:assert/strict';
import test from 'node:test';
import { axeLine, axeProblems, axeSummary, axeTotals } from '../visual-qa/axe-summary.mjs';

const nodes = n => Array.from({ length: n }, () => ({}));
const RESULT = {
  violations: [{ id: 'heading-order', impact: 'moderate', nodes: nodes(1) }, { id: 'button-name', impact: 'critical', nodes: nodes(2) }],
  incomplete: [{ id: 'color-contrast', error: { message: 'crashed' }, nodes: [] }, { id: 'aria-hidden-focus', nodes: nodes(3) }],
};

test('every finding is named, the worst first; only serious and critical ones fail the run', () => {
  const summary = axeSummary(RESULT);
  assert.equal(axeLine(summary), 'critical button-name:2, moderate heading-order:1; did not run: color-contrast');
  assert.deepEqual(axeProblems(summary), ['axe button-name: 2']);
});

test('a rule that crashed is never "no findings" alone', () => {
  assert.equal(axeLine(axeSummary({ incomplete: RESULT.incomplete })), 'no findings; did not run: color-contrast');
  assert.equal(axeLine(axeSummary({})), 'no findings');
});

test('a finding without a severity is shown too', () => {
  assert.equal(axeLine(axeSummary({ violations: [{ id: 'new-rule', impact: null, nodes: nodes(1) }] })), 'unrated new-rule:1');
});

test('the closing lines count captures per rule and leave out captures without a check', () => {
  const axe = axeSummary(RESULT);
  assert.deepEqual(axeTotals([{ name: 'duel', viewport: 'phone-390', axe }, { name: 'duel', viewport: 'desktop-1280', axe: axeSummary({ violations: [RESULT.violations[0]] }) }, { name: 'home', viewport: 'phone-390' }]), [
    'accessibility: 2 captures checked',
    '  critical button-name: 1 (duel phone-390)',
    '  moderate heading-order: 2 (duel phone-390, duel desktop-1280)',
    '  did not run: color-contrast: 1 (duel phone-390)',
  ]);
  assert.deepEqual(axeTotals([{ name: 'home', viewport: 'phone-390', axe: axeSummary({}) }]), ['accessibility: 1 captures checked, no findings']);
});
