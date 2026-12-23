import React from 'react';
import { jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { board, header, profile, row, unsupported, weatherBoard, weatherEntry } from '../../utils/__fixtures__/roleEarningsFixtures';

const state = { leaderboard: 'configured', earnings: 'configured', loading: false, error: null };
await jest.unstable_mockModule('../../hooks/useCapabilities', () => ({ useCapabilities: () => ({
  capabilities: { features: { leaderboard: { status: state.leaderboard }, earningsRead: { status: state.earnings } } },
  loading: state.loading, error: state.error,
}) }));
await jest.unstable_mockModule('../../hooks/useProtocolTransition', () => ({ useProtocolTransition: () => ({ transition: null }) }));
await jest.unstable_mockModule('../../config/features', () => ({ FEATURES: { leaderboard: true, leaderboardRegions: false } }));
await jest.unstable_mockModule('../../contexts/WalletContext.jsx', () => ({ useOptionalWallet: () => null }));
await jest.unstable_mockModule('../../hooks/useWalletConnection', () => ({ useWalletConnection: () => ({ account: null }) }));
await jest.unstable_mockModule('react-router-dom', () => ({
  Link: ({ to, children, ...rest }) => <a href={to} {...rest}>{children}</a>,
  useParams: () => ({ address: row().profileKey }),
}));
await jest.unstable_mockModule('../../utils/earnShareCard', () => ({ downloadOrShareEarnCard: jest.fn() }));
const { CapabilitiesProvider } = await import('../../contexts/CapabilitiesContext');
const { default: Page } = await import('../ContributorLeaderboardPage');
const { default: Recap } = await import('../WeatherRecapPage');
const { default: GlobalLeaderboard } = await import('../../components/Leaderboard/GlobalLeaderboard');
const { earningsQuery, EARNING_ROLES, EARNING_PERIODS, NODE_PAYMENT_NOTICE, shortRolePayment, validateWeatherBoard, weatherBoardQuery } = await import('../../utils/roleEarnings');
const response = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
const legacy = () => response({ entries: [], updatedAt: '2026-10-11T12:01:00Z' });
const serve = handler => { global.fetch = jest.fn((url, options) => String(url).startsWith('/api/earnings/') ? handler(String(url), options) : Promise.resolve(legacy())); };
const mount = component => render(<CapabilitiesProvider>{component ?? <Page />}</CapabilitiesProvider>);
const roleSection = () => screen.getByRole('region', { name: 'Payments by role' });
const card = name => within(roleSection()).getByRole('region', { name });
const producers = () => card('Block producers');
const selectPeriod = name => fireEvent.click(within(roleSection()).getByRole('button', { name }));
const roleOf = url => new URL(url, 'http://x').searchParams.get('role');
const periodOf = url => new URL(url, 'http://x').searchParams.get('period');
const reads = () => global.fetch.mock.calls.map(([url]) => String(url)).filter(url => url.includes('/leaderboard?'));
beforeEach(() => {
  Object.assign(state, { leaderboard: 'configured', earnings: 'configured', loading: false, error: null });
  globalThis.__VITE_ENV__ = { VITE_PUBLIC_READONLY_PATHS: 'true' };
  serve(async url => response(board(roleOf(url), periodOf(url))));
});
afterEach(() => { cleanup(); jest.restoreAllMocks(); });

test('mounted public page fetches exact B2 grammar and lossless amounts, profile links use the opaque key only', async () => {
  serve(async () => response(board('producer', 'all', { rows: [row({ displayName: 'N5 node' }), row({ rank: 2, profileKey: 'c_abcdef0123456789abcdef01', displayName: 'Operator-abcdef01', paidBaseUnits: '1', paidDisplay: '0.00000001' })] })));
  const view = mount();
  expect(await within(producers()).findByText('N5 node')).toBeTruthy();
  expect(within(producers()).getByTitle('90,071,992.54740993 WRF')).toBeTruthy();
  expect(within(producers()).getByTitle('0.00000001 WRF')).toBeTruthy();
  // S6: public profile links go to /contributor/<c_ key>; never /impact, never an address.
  expect([...producers().querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual([
    '/contributor/c_0123456789abcdef01234567',
    '/contributor/c_abcdef0123456789abcdef01',
  ]);
  expect(view.container.innerHTML).not.toMatch(/0x[0-9a-f]{40}/i);
});

test('all role/period/limit queries match ordered admitted grammar, no extra filters', () => {
  for (const { key: role } of EARNING_ROLES) for (const { key: period } of EARNING_PERIODS) for (const limit of [1, 30]) {
    const query = earningsQuery(role, period, limit);
    expect(query).toBe(`/api/earnings/leaderboard?role=${role}&period=${period}&limit=${limit}`);
    expect(query).toMatch(/^\/api\/earnings\/leaderboard\?role=(contribution|attester|producer|node|forecast)&period=(all|7d|30d)&limit=([1-9]|[12][0-9]|30)$/);
  }
  expect(() => earningsQuery('faucet', 'all')).toThrow();
  expect(() => earningsQuery('producer', '24h')).toThrow();
  expect(() => earningsQuery('producer', 'all', 31)).toThrow();
});

test.each(['N5 node', 'Mango', 'Workstation', 'Operator-01234567'])('displays backend label %s', async label => {
  serve(async () => response(board('producer', 'all', { rows: [row({ displayName: label })] })));
  mount(); expect(await within(producers()).findByText(label)).toBeTruthy();
});

test('unapproved label remains neutral; no hostname, badge or wallet inference', async () => {
  serve(async () => response(board('producer', 'all', { rows: [row({ displayName: 'arbitrary-private-host' })] })));
  mount(); expect(await within(producers()).findByText('Unknown operator')).toBeTruthy();
  expect(roleSection().textContent).not.toMatch(/arbitrary-private-host|Mango|Workstation/);
});

test('operator preview permits only the opaque profile key link', async () => {
  globalThis.__VITE_ENV__ = { VITE_ENABLE_FULL_STUDIO: 'true' };
  mount();
  expect(await within(producers()).findByRole('link', { name: 'Operator-01234567' })).toHaveAttribute('href', `/impact/${row().profileKey}`);
});

test.each(['unavailable', 'reachable', 'simulated', undefined])('earnings capability %s hides the role lists and prevents new fetch', async status => {
  state.earnings = status; mount();
  await waitFor(() => expect(global.fetch).toHaveBeenCalled());
  expect(screen.queryByRole('region', { name: 'Payments by role' })).toBeNull();
  expect(global.fetch.mock.calls.some(([url]) => String(url).startsWith('/api/earnings/'))).toBe(false);
});

test.each(['operational', 'degraded', 'configured'])('accepts read-ready earnings capability %s', async status => {
  state.earnings = status; mount(); expect(await within(producers()).findByTitle('90,071,992.54740993 WRF')).toBeTruthy();
});

test.each(['leaderboard-off', 'loading', 'poll-error'])('existing leaderboardRead remains required: %s', async mode => {
  if (mode === 'leaderboard-off') state.leaderboard = 'unavailable';
  if (mode === 'loading') state.loading = true;
  if (mode === 'poll-error') state.error = new Error('capability failed');
  mount(); await waitFor(() => expect(global.fetch).toHaveBeenCalled());
  expect(screen.queryByRole('region', { name: 'Payments by role' })).toBeNull();
  expect(global.fetch.mock.calls.some(([url]) => String(url).startsWith('/api/earnings/'))).toBe(false);
});

test('the old "not implemented" node text is gone', () => {
  expect(NODE_PAYMENT_NOTICE).not.toMatch(/not implemented/i);
});

describe('the Weather data list reads the weather board', () => {
  const weatherUrl = period => `/api/weather/leaderboard?metric=earnings&period=${period}&limit=30`;
  const serveWeather = handler => { global.fetch = jest.fn(async url => {
    const target = String(url);
    if (target.startsWith('/api/earnings/')) return response(board(roleOf(target), periodOf(target)));
    if (target.startsWith('/api/weather/leaderboard') && target.includes('limit=30')) return handler(target);
    return legacy();
  }); };
  const calls = () => global.fetch.mock.calls.map(([url]) => String(url));

  test('shows lifetime amounts from the exact base units, with no call to the role board', async () => {
    serveWeather(async () => response(weatherBoard('all', { entries: [
      weatherEntry({ value: 1 }),
      weatherEntry({ rank: 2, profileKey: 'c_abcdef0123456789abcdef01', displayName: 'Harbor station', isYou: true, walletAddress: `0x${'b2'.repeat(20)}`, earningsBaseUnits: '9007199254740993', earningsWrf: '90071992.54740993' }),
    ] })));
    mount();
    expect(await within(card('Weather data')).findByText('Ridge Road station')).toBeTruthy();
    expect(within(card('Weather data')).getByText('1,234.5 WRF')).toBeTruthy();
    expect(within(card('Weather data')).getByTitle('90,071,992.54740993 WRF')).toBeTruthy();
    expect(within(card('Weather data')).getByText('you')).toBeTruthy();
    expect(within(card('Weather data')).getByText(/Amounts are lifetime totals/)).toBeTruthy();
    expect(within(card('Weather data')).queryByText(/Counted up to block/)).toBeNull();
    expect(within(card('Weather data')).queryByText(/unavailable/)).toBeNull();
    expect(calls()).toContain(weatherUrl('all'));
    expect(calls().some(url => url.includes('role=contribution'))).toBe(false);
  });

  test.each(['7d', '30d'])('period %s asks the board for that period', async period => {
    serveWeather(async target => response(weatherBoard(new URL(target, 'http://x').searchParams.get('period'))));
    mount();
    await within(card('Weather data')).findByText('Ridge Road station');
    selectPeriod(period === '7d' ? '7 days' : '30 days');
    await waitFor(() => expect(calls()).toContain(weatherUrl(period)));
    expect(await within(card('Weather data')).findByText('Ridge Road station')).toBeTruthy();
  });

  test('every query is in the shape the edge admits', () => {
    for (const { key } of EARNING_PERIODS) {
      expect(weatherBoardQuery(key)).toBe(weatherUrl(key));
      expect(weatherBoardQuery(key).split('?')[1]).toMatch(/^metric=(earnings|submissions|quality_score|streak)&period=(7d|30d|all)&limit=([1-9]|[12][0-9]|30)$/);
    }
    expect(() => weatherBoardQuery('1y')).toThrow();
    expect(() => weatherBoardQuery('all', 31)).toThrow();
  });

  test('an empty clean answer has its own message', async () => {
    serveWeather(async () => response(weatherBoard('all', { entries: [] })));
    mount();
    expect(await within(card('Weather data')).findByText('No station rewards have been paid yet.')).toBeTruthy();
    expect(within(card('Weather data')).queryByRole('table')).toBeNull();
  });

  test('a failure shows Retry, and Retry fetches again', async () => {
    let status = 503;
    serveWeather(async () => (status === 200 ? response(weatherBoard()) : response({ success: false, unavailable: ['earnings'] }, status)));
    mount();
    expect(await within(card('Weather data')).findByRole('alert')).toBeTruthy();
    status = 200;
    fireEvent.click(within(card('Weather data')).getByRole('button', { name: /^Retry/ }));
    expect(await within(card('Weather data')).findByText('Ridge Road station')).toBeTruthy();
  });

  test.each([
    ['not successful', { success: false }],
    ['wrong metric', { metric: 'streak' }],
    ['wrong period', { period: '7d' }],
    ['not lifetime', { earningsScope: 'window' }],
    ['marked unavailable', { unavailable: ['earnings'] }],
    ['amounts unavailable', { amountUnits: { ...weatherBoard().amountUnits, available: false } }],
    ['wrong denomination', { amountUnits: { ...weatherBoard().amountUnits, denomination: 'GWEI' } }],
    ['entries not a list', { entries: null }],
    ['too many rows', { entries: Array.from({ length: 31 }, (_, i) => weatherEntry({ rank: i + 1, profileKey: null })) }],
    ['null amount', { entries: [weatherEntry({ earningsBaseUnits: null, earningsWrf: null })] }],
    ['number amount', { entries: [weatherEntry({ earningsBaseUnits: 123 })] }],
    ['display disagrees', { entries: [weatherEntry({ earningsWrf: '1' })] }],
    ['rank gap', { entries: [weatherEntry({ rank: 2 })] }],
    ['repeated key', { entries: [weatherEntry(), weatherEntry({ rank: 2 })] }],
    ['raw address on another row', { entries: [weatherEntry({ walletAddress: `0x${'a1'.repeat(20)}` })] }],
    ['address in a name', { entries: [weatherEntry({ displayName: `0x${'a1'.repeat(20)}` })] }],
    ['blank name', { entries: [weatherEntry({ displayName: ' ' })] }],
    ['bad key', { entries: [weatherEntry({ profileKey: '0xabc' })] }],
  ])('refuses the whole board: %s', (_, over) => {
    expect(() => validateWeatherBoard(weatherBoard('all', over), 'all')).toThrow('Role payments unavailable');
  });

  test('the row carries no `value` double', () => {
    const { rows } = validateWeatherBoard(weatherBoard('all', { entries: [weatherEntry({ value: 999 })] }), 'all');
    expect(rows[0].paidBaseUnits).toBe('123450000000');
    expect(rows[0].value).toBeUndefined();
  });
});

test('nodes have no list: the notice, no request, no ranking and no zero payment', async () => {
  mount(); await within(producers()).findByTitle('90,071,992.54740993 WRF');
  const nodes = card('Nodes');
  expect(within(nodes).getByText('Bonded nodes are paid. This list does not show node payments yet.')).toBeTruthy();
  expect(within(nodes).queryByRole('table')).toBeNull();
  expect(nodes.textContent).not.toContain('0 WRF');
  expect(reads().some(url => url.includes('role=node'))).toBe(false);
});

test('forecasting has no list yet: it says so, asks for nothing and offers no Retry', async () => {
  mount(); await within(producers()).findByRole('table');
  const forecasting = card('Forecasting');
  expect(forecasting).toHaveTextContent('There is no list for forecasting yet.');
  expect(within(forecasting).queryByRole('button')).toBeNull();
  expect(reads().some(url => url.includes('role=forecast'))).toBe(false);
});

test('one list that cannot be read says so by itself; the others stand', async () => {
  serve(async url => (roleOf(url) === 'attester' ? response({}, 503) : response(board(roleOf(url), periodOf(url)))));
  mount(); await within(producers()).findByRole('table');
  expect(await within(card('Oracles & attesters')).findByRole('alert')).toHaveTextContent('This list is unavailable right now.');
  expect(within(producers()).queryByRole('alert')).toBeNull();
});

test.each([
  ['1583978588754', '15,839.78 WRF'], ['1', '<0.01 WRF'], ['999999', '<0.01 WRF'], ['1000000', '0.01 WRF'], ['0', '0 WRF'], ['120000000', '1.2 WRF'], ['9007199254740993', '90,071,992.54 WRF'], ['x', null],
])('a list shows %s base units as %s', (units, text) => expect(shortRolePayment(units)).toBe(text));

describe('every role at once', () => {
  const weather = '/api/weather/leaderboard?metric=earnings&period=all&limit=30';
  const all = period => [weather, ...['attester', 'producer'].map(role => `/api/earnings/leaderboard?role=${role}&period=${period}&limit=30`)].map(url => url.replace('period=all', `period=${period}`));
  beforeEach(() => { global.fetch = jest.fn(async url => response(String(url).startsWith('/api/earnings/') ? board(roleOf(url), periodOf(url)) : weatherBoard(periodOf(url)))); });

  test('one page view makes exactly three list reads, one per role that has a list', async () => {
    mount(); await within(producers()).findByRole('table');
    expect(EARNING_ROLES.map(({ label }) => card(label).getAttribute('aria-label'))).toEqual(['Weather data', 'Oracles & attesters', 'Block producers', 'Nodes', 'Forecasting']);
    expect(reads().sort()).toEqual(all('all').sort());
    expect(roleSection().textContent).toMatch(/there is no overall winner/);
  });

  test('one time range moves every list, and going back to a range already seen asks nothing', async () => {
    mount(); await within(producers()).findByRole('table');
    selectPeriod('7 days'); await within(producers()).findByRole('table');
    expect(reads().slice(3).sort()).toEqual(all('7d').sort());
    selectPeriod('All time');
    expect(within(producers()).getByRole('table')).toBeTruthy();
    selectPeriod('7 days');
    await act(async () => {});
    expect(reads()).toHaveLength(6);
    expect(within(roleSection()).getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('a list shows five rows and your own, and the rest on request without a read', async () => {
    const rows = Array.from({ length: 8 }, (_, i) => row({ rank: i + 1, profileKey: `c_${String(i).repeat(24)}`, displayName: `Operator-0000000${i}`, isYou: i === 6 }));
    global.fetch = jest.fn(async url => response(String(url).startsWith('/api/earnings/') ? board(roleOf(url), 'all', { rows }) : weatherBoard()));
    mount(); await within(producers()).findByRole('table');
    const ranks = () => [...producers().querySelectorAll('tbody tr')].map(tr => tr.cells[0].textContent);
    expect(ranks()).toEqual(['1', '2', '3', '4', '5', '7']);
    fireEvent.click(within(producers()).getByRole('button', { name: 'Show all 8 · Block producers' }));
    expect(ranks()).toHaveLength(8);
    expect(reads()).toHaveLength(3);
  });

  test('stations by readings, quality or streak load only when opened, for the same time range, without a second earnings list', async () => {
    mount(); await within(producers()).findByRole('table');
    selectPeriod('30 days'); await within(producers()).findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Rank stations by readings, quality or streak' }));
    await waitFor(() => expect(reads()).toHaveLength(7));
    expect(reads().at(-1)).toBe('/api/weather/leaderboard?metric=submissions&period=30d&limit=25');
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Readings', 'Quality', 'Streak']);
  });
});

test.each(['incomplete', 'bad-row', 'scope', 'units', 'mismatched-display', 'http-503'])('no partial ranking on %s; Retry restores complete response', async failure => {
  let ready = false;
  serve(async url => {
    if (ready || roleOf(url) !== 'producer') return response(board(roleOf(url), periodOf(url)));
    const data = board();
    if (failure === 'incomplete') data.coverage.complete = false;
    if (failure === 'bad-row') data.rows.push(row({ rank: 2, paidBaseUnits: null }));
    if (failure === 'scope') data.effectiveScope = '7d';
    if (failure === 'units') data.units.scale = '1000';
    if (failure === 'mismatched-display') data.rows[0].paidDisplay = '1.00000000';
    return response(data, failure === 'http-503' ? 503 : 200);
  });
  mount(); await within(producers()).findByRole('button', { name: 'Retry · Block producers' });
  expect(within(producers()).queryByRole('table')).toBeNull();
  expect(within(producers()).queryByTitle('90,071,992.54740993 WRF')).toBeNull();
  ready = true; fireEvent.click(within(producers()).getByRole('button', { name: 'Retry · Block producers' }));
  expect(await within(producers()).findByTitle('90,071,992.54740993 WRF')).toBeTruthy();
});

test('a time range switch ignores a stale answer even if transport ignores AbortSignal', async () => {
  let resolveOld; let oldSignal;
  serve((url, options) => {
    if (url === earningsQuery('producer', 'all')) { oldSignal = options.signal; return new Promise(resolve => { resolveOld = resolve; }); }
    return Promise.resolve(response(board(roleOf(url), periodOf(url), { rows: [row({ displayName: 'Workstation' })] })));
  });
  mount(); await waitFor(() => expect(resolveOld).toBeDefined());
  selectPeriod('7 days');
  expect(await within(producers()).findByText('Workstation')).toBeTruthy();
  expect(oldSignal.aborted).toBe(true);
  await act(async () => { resolveOld(response(board('producer', 'all', { rows: [row({ displayName: 'N5 node' })] }))); });
  expect(within(producers()).queryByText('N5 node')).toBeNull();
  expect(within(producers()).getByText('Workstation')).toBeTruthy();
});

test('capability OFF unmounts role rows and aborts outstanding request', async () => {
  let signal; serve((_url, options) => { signal = options.signal; return new Promise(() => {}); });
  const view = mount(); await waitFor(() => expect(signal).toBeDefined());
  state.earnings = 'unavailable'; view.rerender(<CapabilitiesProvider><Page /></CapabilitiesProvider>);
  expect(screen.queryByRole('region', { name: 'Payments by role' })).toBeNull(); expect(signal.aborted).toBe(true);
});

test('mounted chain-only WeatherRecap fetches public role totals without private legacy amount or made-up weather stats', async () => {
  global.fetch = jest.fn(async () => response({ success: true, profile: profile() }));
  mount(<Recap />);
  const section = await screen.findByRole('region', { name: 'Role payment totals' });
  expect(global.fetch.mock.calls[0][0]).toBe(`/api/operators/${row().profileKey}/profile`);
  expect(within(section).getByText('90,071,992.54740993 WRF', { exact: false })).toBeTruthy();
  expect(within(section).getByText('0 WRF')).toBeTruthy();
  expect(within(section).getByText('Bonded nodes are paid. This list does not show node payments yet.')).toBeTruthy();
  expect(within(section).getAllByText('Payments unavailable')).toHaveLength(2);
  expect(screen.queryByText('Readings submitted')).toBeNull();
  expect(screen.queryByText('WRF earned')).toBeNull();
  expect(screen.queryByText('Download / share PNG')).toBeNull();
  expect(screen.queryByText('No forecast payments observed')).toBeNull();
});

test('null or incomplete profile totals stay withheld; legacy DB values cannot fill them', async () => {
  const data = profile({ weatherStatisticsAvailable: true, totalSubmissions: 1, stationCount: 1, currentStreak: 1, longestStreak: 1, qualityScore: 90, totalRewardsEarned: null });
  data.roleEarnings.roles.producer.paidBaseUnits = null;
  data.roleEarnings.roles.attester.coverage = { ...header().coverage, complete: false };
  global.fetch = jest.fn(async () => response({ success: true, profile: data }));
  mount(<Recap />);
  const section = await screen.findByRole('region', { name: 'Role payment totals' });
  expect(within(section).getAllByText('Payments unavailable')).toHaveLength(4);
  expect(within(section).queryByText('0 WRF')).toBeNull(); expect(screen.queryByText('WRF earned')).toBeNull();
});

test('role totals hidden when capability is OFF, including cached role payload', async () => {
  state.earnings = 'unavailable'; global.fetch = jest.fn(async () => response({ success: true, profile: profile() }));
  mount(<Recap />); await screen.findByText('Weather statistics are unavailable for this operator.');
  expect(screen.queryByRole('region', { name: 'Role payment totals' })).toBeNull();
});

test('internal GlobalLeaderboard reads the same role contract even when its legacy weather read fails', async () => {
  global.fetch = jest.fn(async url => String(url).startsWith('/api/earnings/') ? response(board(roleOf(url), periodOf(url))) :
    new Response(JSON.stringify({ error: 'unavailable' }), { status: 503, headers: { 'content-type': 'application/json' } }));
  mount(<GlobalLeaderboard />);
  expect(await within(producers()).findByTitle('90,071,992.54740993 WRF')).toBeTruthy();
  expect(global.fetch.mock.calls.some(([url]) => url === earningsQuery('producer', 'all'))).toBe(true);
});
