// Ratchet-down record for the frontend#352 baseline audit (PR #398, class C).
// Kept in its own file so parallel ratchet-down PRs do not edit the same lines.
//
// This file is not gated: it does not fabricate anything.
//   - ManualSetupFlow.tsx matched only because a comment described the check it
//     replaced ("... simulation"); the validator calls POST /weather/stations/verify-key.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const checker = path.resolve('scripts/check-ungated-fabrication.mjs');

const RETIRED = [
  'src/components/Onboarding/ManualSetupFlow.tsx',
];

test('frontend#352 audit: false-positive / fake-delay entries stay removed', () => {
  const baseline = JSON.parse(
    fs.readFileSync(path.resolve('scripts/ungated-fabrication-baseline.json'), 'utf8'),
  );
  for (const entry of RETIRED) {
    assert.ok(fs.existsSync(path.resolve(entry)), `${entry} still exists`);
    assert.ok(!baseline.includes(entry), `${entry} is back in the baseline`);
  }
  const result = spawnSync(process.execPath, [checker], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});
