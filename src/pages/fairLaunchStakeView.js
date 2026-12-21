// Presentation only: decides what the stake panel may claim. Wire values are never altered.
export const LOADING = 'Loading';
export const UNAVAILABLE = 'Unavailable';

const AMOUNT_FIELDS = ['stake_required', 'stake_locked', 'spendable_balance', 'earned_balance_total'];

const maturityOf = data => {
  // Nodes without the two booleans still send 100 when no requirement exists, so the
  // requirement itself decides whether the percentage was measured.
  const measured =
    Number(data.stake_required) > 0 &&
    data.account_initialized !== false &&
    data.maturity_measured !== false;
  if (data.account_initialized === false) {
    return { percent: null, label: 'Not measured: account not initialized' };
  }
  if (!measured) {
    return { percent: null, label: 'Not measured: no stake requirement recorded' };
  }
  if (!Number.isFinite(data.maturity_percent)) {
    return { percent: null, label: UNAVAILABLE };
  }
  return { percent: data.maturity_percent, label: `${data.maturity_percent.toFixed(1)}%` };
};

/**
 * @param record last successful read, `{ address, data }`, or null
 * @param failure message of the latest read for this address, or ''
 */
export const stakeView = (record, address, failure) => {
  const data = record && record.address === address ? record.data : null;
  if (!data) {
    const missing = failure ? UNAVAILABLE : LOADING;
    return {
      amounts: Object.fromEntries(AMOUNT_FIELDS.map(field => [field, missing])),
      maturity: { percent: null, label: missing },
      note: failure ? `Stake status unavailable: ${failure}` : 'Loading stake status.',
    };
  }
  return {
    amounts: Object.fromEntries(AMOUNT_FIELDS.map(field => [field, data[field] ?? UNAVAILABLE])),
    maturity: maturityOf(data),
    note: failure
      ? `Stale: the last refresh failed (${failure}). Showing the last successful reading.`
      : data.note || '',
  };
};
