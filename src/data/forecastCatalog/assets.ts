import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import example from './catalog-v1.json' with { type: 'json' };
import original from './round-report.json?raw' with { type: 'json' };

export { example };

// The sole approved local asset is the fictional closed round. The imported
// catalog cannot select a path, supply bytes or authorize a new download.
const pin = 'f5443464b04faaf3a3e07640335c8ad79d5cf812c2bc3b3fa7a952ea09a6b598';
const approved = example.rounds.find(row => row.round_id === 'demo-1');
type Round = typeof example.rounds[number];

export function localReport(source: string, round: Round): Blob | null {
  const report = round.report;
  if (source !== 'synthetic' || round.status !== 'closed' || round.publication !== 'available'
    || !approved?.report || report?.sha256 !== pin || approved.report.sha256 !== pin
    || round.round_id !== approved.round_id || round.round_sha256 !== approved.round_sha256
    || round.target_utc !== approved.target_utc || round.airport_count !== approved.airport_count
    || report.seal_sha256 !== approved.report.seal_sha256 || report.truth_sha256 !== approved.report.truth_sha256) return null;
  const bytes = new TextEncoder().encode(original);
  if (bytes.length !== report.bytes || bytesToHex(sha256(bytes)) !== pin) return null;
  return new Blob([bytes], { type: 'application/json' });
}
