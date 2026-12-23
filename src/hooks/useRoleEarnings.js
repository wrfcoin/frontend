import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import CapabilitiesContext from '../contexts/CapabilitiesContext';
import { getAuthToken } from '../services/authTokenStore';
import { earningsQuery, validateRoleBoard, validateWeatherBoard, weatherBoardQuery } from '../utils/roleEarnings';

export function useRoleEarningsEnabled() {
  const capabilities = useContext(CapabilitiesContext);
  return Boolean(capabilities && !capabilities.loading && !capabilities.error &&
    capabilities.isFeatureEnabled('leaderboardRead') && capabilities.isFeatureEnabled('earningsRead'));
}

/**
 * One role's list. A complete answer is kept while the page is open, so going back to a time range already seen costs
 * no request: the public edge allows a visitor 30 reads a minute, and the leaderboard shows every role at once.
 * `refetch` always asks again.
 */
export function useRoleEarnings(role, period, enabled) {
  const key = `${role}:${period}:${enabled}`;
  const generation = useRef(0);
  const controller = useRef(null);
  const [result, setResult] = useState(null);
  const kept = useRef(new Map());
  const refetch = useCallback(async () => {
    controller.current?.abort();
    const id = ++generation.current;
    if (!enabled) { kept.current.clear(); setResult(null); return; }
    const request = new AbortController();
    controller.current = request;
    setResult({ key, loading: true, data: null, unavailable: false });
    const current = () => id === generation.current && !request.signal.aborted;
    try {
      const token = getAuthToken();
      const weather = role === 'contribution';
      const response = await fetch(weather ? weatherBoardQuery(period) : earningsQuery(role, period), {
        signal: request.signal,
        ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      });
      if (!response.ok) throw new Error('Role payments unavailable');
      const body = await response.json();
      const data = weather ? validateWeatherBoard(body, period) : validateRoleBoard(body, role, period);
      if (!current()) return;
      const ready = { key, loading: false, data, unavailable: false };
      kept.current.set(key, ready);
      setResult(ready);
    } catch {
      if (current()) setResult({ key, loading: false, data: null, unavailable: true });
    }
  }, [key, role, period, enabled]);
  useEffect(() => {
    const ready = enabled && kept.current.get(key);
    if (ready) setResult(ready);
    else void refetch();
    return () => { controller.current?.abort(); ++generation.current; };
  }, [refetch, key, enabled]);
  // Hide prior rows in the switch render itself, before the effect runs.
  return { ...(result?.key === key ? result : { loading: enabled, data: null, unavailable: false }), refetch };
}
