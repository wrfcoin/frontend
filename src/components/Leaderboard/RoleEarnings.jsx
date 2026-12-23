import React, { useState } from 'react';
import { useRoleEarnings, useRoleEarningsEnabled } from '../../hooks/useRoleEarnings';
import { EARNING_ROLES, EARNING_PERIODS, FORECAST_LIST_NOTICE, NODE_PAYMENT_NOTICE, formatRolePayment, shortRolePayment, roleDisplayName, visibleRoleAmount } from '../../utils/roleEarnings';
import { shortAddr } from '../../utils/publicAddress';
import { CONTRIBUTOR_KEY_RE } from '../../services/publicReadonlyApi';
import { isPublicTestnetPath, isFullStudioEnabled, isPublicReadonlyEnabled, isOperatorPreviewEnabled } from '../../config/contractSurfacePolicy';
import './RoleEarnings.css';

function reachable(path) {
  return isPublicTestnetPath(path, isFullStudioEnabled(import.meta.env?.VITE_ENABLE_FULL_STUDIO),
    isPublicReadonlyEnabled(import.meta.env?.VITE_PUBLIC_READONLY_PATHS), isOperatorPreviewEnabled(import.meta.env?.VITE_ENABLE_OPERATOR_PREVIEW));
}

// The richer /impact page where it is reachable, else the public opaque-key page (S6).
function profileBase() {
  if (reachable('/impact/:address')) return '/impact';
  return reachable('/contributor/:key') ? '/contributor' : null;
}

const SHORT_LIST = 5;

/** Roles no server has a list for yet: the card says so and asks for nothing. */
const NO_LIST = { node: NODE_PAYMENT_NOTICE, forecast: FORECAST_LIST_NOTICE };

const emptyText = role => (role === 'contribution' ? 'No station rewards have been paid yet.' : 'No payments observed for this role and period.');

function RoleRows({ data, label }) {
  const [all, setAll] = useState(false);
  const base = profileBase();
  const nameOf = row => (data.lifetimeAmounts ? row.displayName : roleDisplayName(row.displayName));
  // The short list keeps the visitor's own row, wherever it ranks.
  const rows = all ? data.rows : data.rows.filter((row, i) => i < SHORT_LIST || row.isYou === true);
  return <>
    <table className="lb-table">
      <thead><tr><th>Rank</th><th>Name</th><th className="lb-th--num">WRF paid</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.rank}>
        <td>{row.rank}</td>
        <td>
          {base && CONTRIBUTOR_KEY_RE.test(String(row.profileKey)) ? <a href={`${base}/${row.profileKey}`}>{nameOf(row)}</a> : <span>{nameOf(row)}</span>}
          {row.isYou === true && <span className="lb-you-pill">you</span>}
          <span className="lb-addr">{shortAddr(row.shortAddress)}</span>
        </td>
        <td className="lb-td--num" title={formatRolePayment(row.paidBaseUnits)}>{shortRolePayment(row.paidBaseUnits)}</td>
      </tr>)}</tbody>
    </table>
    {data.rows.length > SHORT_LIST && <button type="button" className="lb-tab" aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? 'Show fewer' : `Show all ${data.rows.length}`}<span className="lb-visually-hidden"> · {label}</span>
    </button>}
  </>;
}

function RoleCard({ role, label, period }) {
  const listed = !NO_LIST[role];
  const { data, loading, unavailable, refetch } = useRoleEarnings(role, period, listed);
  let body = null;
  if (!listed) body = <p>{NO_LIST[role]}</p>;
  else if (loading) body = <p role="status">Loading…</p>;
  else if (unavailable) {
    body = <div role="alert">This list is unavailable right now.{' '}
      <button type="button" onClick={() => refetch()}>Retry<span className="lb-visually-hidden"> · {label}</span></button>
    </div>;
  } else if (data) {
    body = <>
      <p className="lb-role-note">{data.lifetimeAmounts ? 'Amounts are lifetime totals. The time range changes the order, not the amount.' : `Counted up to block ${Number(data.asOf.height).toLocaleString()}.`}</p>
      {data.rows.length === 0 ? <p>{emptyText(role)}</p> : <RoleRows key={period} data={data} label={label} />}
    </>;
  }
  return <section className="lb-role-card" aria-label={label}><h3>{label}</h3>{body}</section>;
}

/** Every role at once under one time range. `more` renders what else follows the same range. */
function EnabledRoleBoard({ more }) {
  const [period, setPeriod] = useState('all');
  return <>
    <section aria-label="Payments by role" className="lb-role-payments">
      <h2>Payments by role</h2>
      <p>Each role is paid for different work, so there is no overall winner. Recent totals can still change.</p>
      <div className="lb-tabbar" role="group" aria-label="Time range">
        {EARNING_PERIODS.map(p => <button type="button" className={`lb-tab ${period === p.key ? 'lb-tab--active' : ''}`} key={p.key}
          aria-pressed={period === p.key} onClick={() => setPeriod(p.key)}>{p.label}</button>)}
      </div>
      <div className="lb-role-grid">
        {EARNING_ROLES.map(({ key, label }) => <RoleCard key={key} role={key} label={label} period={period} />)}
      </div>
    </section>
    {more?.(period)}
  </>;
}

export default function RoleEarningsBoard({ more }) {
  return useRoleEarningsEnabled() ? <EnabledRoleBoard more={more} /> : null;
}

export function RoleEarningsSummary({ earnings, onRetry }) {
  const enabled = useRoleEarningsEnabled();
  if (!enabled) return null;
  return <section className="recap-section role-payment-summary" aria-label="Role payment totals">
    <h2>Payments by role · All time</h2>
    <p>Public role totals from confirmed canonical payments. An overall total is unavailable while some roles lack paid-event coverage.</p>
    <dl>{EARNING_ROLES.map(({ key, label }) => {
      const entry = earnings?.roles?.[key];
      const amount = key === 'node' ? null : visibleRoleAmount(earnings, entry, key);
      return <React.Fragment key={key}><dt>{label}</dt><dd>
        {key === 'node' ? NODE_PAYMENT_NOTICE : amount ?? 'Payments unavailable'}
        {amount !== null && entry.displayName && <span> · {roleDisplayName(entry.displayName)}</span>}
      </dd></React.Fragment>;
    })}</dl>
    {onRetry && <button type="button" onClick={onRetry}>Retry role totals</button>}
  </section>;
}
