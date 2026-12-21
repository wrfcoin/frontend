import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fairLaunchService } from '../services/fairLaunchService';
import './FairLaunchStatusPage.css';
import { LOADING, UNAVAILABLE, stakeView } from './fairLaunchStakeView';

const DEFAULT_ADDRESS = '0x0000000000000000000000000000000000000000';

const formatEpoch = epochSeconds => {
  if (!epochSeconds) {
    return '-';
  }
  try {
    return new Date(epochSeconds * 1000).toLocaleString();
  } catch {
    return '-';
  }
};

const FairLaunchStatusPage = () => {
  const [addressInput, setAddressInput] = useState(DEFAULT_ADDRESS);
  const [activeAddress, setActiveAddress] = useState(DEFAULT_ADDRESS);
  const [commitLookupInput, setCommitLookupInput] = useState('');
  const [stakeRecord, setStakeRecord] = useState(null);
  const [stakeFailure, setStakeFailure] = useState('');
  const [contributions, setContributions] = useState(null);
  const [contributionsFailed, setContributionsFailed] = useState(false);
  const latestRequest = useRef(0);
  const appliedRequest = useRef(0);
  // Bumped on every address change, so A, B, A does not revive reads from the first visit to A.
  const addressGeneration = useRef(0);
  const [commitStatus, setCommitStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async address => {
    const request = ++latestRequest.current;
    const generation = addressGeneration.current;
    setLoading(true);
    setError('');
    const [stake, statuses] = await Promise.allSettled([
      fairLaunchService.fetchStakeStatus(address),
      fairLaunchService.fetchContributionStatuses(),
    ]);
    // Drop answers from before an address change, or older than one already shown. A slow
    // answer is still used when a newer poll is merely in flight.
    if (generation !== addressGeneration.current || request < appliedRequest.current) {
      return;
    }
    appliedRequest.current = request;
    if (stake.status === 'fulfilled' && stake.value) {
      setStakeRecord({ address, data: stake.value });
      setStakeFailure('');
    } else {
      setStakeFailure(stake.reason?.message || 'empty response');
    }
    if (statuses.status === 'fulfilled') {
      setContributions(statuses.value);
      setContributionsFailed(false);
    } else {
      setContributionsFailed(true);
    }
    const failed = [stake, statuses].find(result => result.status === 'rejected');
    if (failed) {
      setError(failed.reason?.message || 'Failed to load fair-launch status');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadDashboard(activeAddress);

    const intervalId = window.setInterval(() => {
      loadDashboard(activeAddress);
    }, 15000);

    return () => window.clearInterval(intervalId);
  }, [activeAddress, loadDashboard]);

  const stake = stakeView(stakeRecord, activeAddress, stakeFailure);
  const contributionStatuses = contributions ?? [];
  const contributionCount = count => {
    if (contributions) {
      return count;
    }
    return contributionsFailed ? UNAVAILABLE : LOADING;
  };

  const contributionSummary = useMemo(() => {
    const summary = {
      committed: 0,
      revealed: 0,
      attested: 0,
    };

    for (const item of contributions ?? []) {
      if (item.status === 'committed_pending_reveal') {
        summary.committed += 1;
      }
      if (item.status === 'revealed_pending_attestation') {
        summary.revealed += 1;
      }
      if (item.status === 'revealed_attested') {
        summary.attested += 1;
      }
    }

    return summary;
  }, [contributions]);

  const onAddressSubmit = event => {
    event.preventDefault();
    const next = addressInput.trim();
    // Re-submitting the same address does not reload, so its stale marker must stay.
    if (next !== activeAddress) {
      addressGeneration.current += 1;
      setStakeRecord(null);
      setStakeFailure('');
    }
    setActiveAddress(next);
  };

  const onCommitLookup = async event => {
    event.preventDefault();
    if (!commitLookupInput.trim()) {
      setCommitStatus(null);
      return;
    }

    try {
      const result = await fairLaunchService.fetchCommitStatus(commitLookupInput.trim());
      setCommitStatus(result);
    } catch (err) {
      setError(err.message || 'Commit status lookup failed');
    }
  };

  return (
    <div className="fair-launch-page">
      <header className="fair-launch-hero">
        <p className="eyebrow">Native Chain Fair Launch</p>
        <h1>Stake Progress and Commit-Reveal Monitor</h1>
        <p>
          Live view of earned-stake maturity and contribution commit/reveal/attestation state.
        </p>
      </header>

      <section className="fair-launch-controls">
        <form onSubmit={onAddressSubmit} className="address-form">
          <label htmlFor="stake-address">Stake Address</label>
          <div className="control-row">
            <input
              id="stake-address"
              type="text"
              value={addressInput}
              onChange={event => setAddressInput(event.target.value)}
              placeholder="0x..."
            />
            <button type="submit">Load Stake</button>
          </div>
        </form>

        <form onSubmit={onCommitLookup} className="address-form">
          <label htmlFor="commit-id">Commit ID Lookup</label>
          <div className="control-row">
            <input
              id="commit-id"
              type="text"
              value={commitLookupInput}
              onChange={event => setCommitLookupInput(event.target.value)}
              placeholder="commit hash"
            />
            <button type="submit">Lookup</button>
          </div>
        </form>
      </section>

      {error && <div className="status-banner error" role="alert">{error}</div>}
      {loading && <div className="status-banner">Refreshing status data...</div>}

      <section className="stake-panel">
        <h2>Stake Maturity</h2>
        <div className="stake-grid">
          <div className="metric-card">
            <span className="label">Required</span>
            <strong>{stake.amounts.stake_required}</strong>
          </div>
          <div className="metric-card">
            <span className="label">Locked</span>
            <strong>{stake.amounts.stake_locked}</strong>
          </div>
          <div className="metric-card">
            <span className="label">Spendable</span>
            <strong>{stake.amounts.spendable_balance}</strong>
          </div>
          <div className="metric-card">
            <span className="label">Earned Total</span>
            <strong>{stake.amounts.earned_balance_total}</strong>
          </div>
        </div>

        <div className="progress-wrap">
          <div className="progress-labels">
            <span>Maturity</span>
            <span>{stake.maturity.label}</span>
          </div>
          {stake.maturity.percent !== null && (
            <div
              className="progress-track"
              role="progressbar"
              aria-label="Stake maturity"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={stake.maturity.percent}
            >
              <div
                className="progress-fill"
                style={{ width: `${Math.min(stake.maturity.percent, 100)}%` }}
              />
            </div>
          )}
          <p className="progress-note" role="status">{stake.note}</p>
        </div>
      </section>

      <section className="commit-panel">
        <h2>Commit-Reveal Queue</h2>
        {contributions && contributionsFailed && (
          <p className="progress-note" role="status">
            Stale: the last queue refresh failed. Showing the last successful reading.
          </p>
        )}
        <div className="stake-grid">
          <div className="metric-card">
            <span className="label">Committed</span>
            <strong>{contributionCount(contributionSummary.committed)}</strong>
          </div>
          <div className="metric-card">
            <span className="label">Revealed</span>
            <strong>{contributionCount(contributionSummary.revealed)}</strong>
          </div>
          <div className="metric-card">
            <span className="label">Attested</span>
            <strong>{contributionCount(contributionSummary.attested)}</strong>
          </div>
          <div className="metric-card">
            <span className="label">Tracked IDs</span>
            <strong>{contributionCount(contributionStatuses.length)}</strong>
          </div>
        </div>

        <div className="table-shell">
          <table>
            <thead>
              <tr>
                <th>Status</th>
                <th>Commit ID</th>
                <th>Station</th>
                <th>Reveal</th>
                <th>Approvals</th>
                <th>Quorum</th>
              </tr>
            </thead>
            <tbody>
              {contributionStatuses.slice(0, 20).map(item => (
                <tr key={item.commit_id}>
                  <td>{item.status}</td>
                  <td className="mono-cell">{item.commit_id}</td>
                  <td>{item.station_id || '-'}</td>
                  <td>{formatEpoch(item.revealed_at)}</td>
                  <td>
                    {item.approvals}/{item.approvals + item.rejections}
                  </td>
                  <td>
                    {item.has_quorum ? 'Met' : 'Pending'} ({item.oracle_quorum})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {commitStatus && (
        <section className="commit-panel">
          <h2>Commit Lookup Result</h2>
          <div className="lookup-card">
            <p>
              <strong>Status:</strong> {commitStatus.status}
            </p>
            <p>
              <strong>Commit:</strong> <span className="mono-cell">{commitStatus.commit_id}</span>
            </p>
            <p>
              <strong>Station:</strong> {commitStatus.station_id || '-'}
            </p>
            <p>
              <strong>Contribution Type:</strong> {commitStatus.contribution_type || '-'}
            </p>
            <p>
              <strong>Reveal At:</strong> {formatEpoch(commitStatus.revealed_at)}
            </p>
            <p>
              <strong>Attestation:</strong> {commitStatus.approvals}/{commitStatus.approvals + commitStatus.rejections}
              {' '}approved
            </p>
          </div>
        </section>
      )}
    </div>
  );
};

export default FairLaunchStatusPage;
