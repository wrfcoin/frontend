import type {
  StationObservation,
  StationQuality,
  StationSubmissionLogEntry,
  WeatherStation,
} from './types';
import type { ServiceBaseUrls } from './runtime';
import { ApiClient } from './client';
import { toNumber } from './number';
import { toStationAlias } from '../../utils/stationAlias';
import { normalizeStationOwnership, type StationOwnershipView } from '../../utils/stationOwnership';

// backend#1263 derives a public station's status from observation freshness:
// 'live' (recent data), 'stale' (data, but old) or 'registered' (registered,
// no observation yet). The owner's neutral-label ruling (frontend#415): a
// station that never reported is "Registered", not a red "Offline", and a
// status this app does not recognise is "unknown", not "offline".
export function normalizeStationStatus(status?: unknown): WeatherStation['status'] {
  const normalized = typeof status === 'string' ? status.trim().toLowerCase() : '';
  switch (normalized) {
  case 'online':
  case 'live':
  case 'active': // pre-#1263 registration flag; still accepted by the backend
    return 'live';
  case 'stale':
    return 'stale';
  case 'registered':
    return 'registered';
  case 'sleeping':
  case 'idle':
    return 'sleeping';
  case 'maintenance':
    return 'maintenance';
  case 'offline':
  case 'inactive':
    return 'offline';
  default:
    return 'unknown';
  }
}

export class WeatherService {
  private readonly client: ApiClient;

  constructor(baseUrls: ServiceBaseUrls) {
    this.client = new ApiClient({ baseUrl: baseUrls.weather });
  }

  async getStations(): Promise<WeatherStation[]> {
    // backend weather-routes.js: the coordinate-less GET /api/weather/stations
    // always answers with the envelope
    // { stations, total, hasMore, nextCursor, source }, never a bare array.
    const response = await this.client.get<unknown>('/weather/stations');
    const stations = unwrapStations(response);

    return stations.map((station: any) => ({
      // Owner ruling 2026-09-27 07:15Z: raw station ids carry owners' first
      // names, so the anonymous API serves an opaque public `alias`
      // (st_ + 12 hex; backend weather-routes.js) and the station routes
      // accept it. The alias is THE station id everywhere in this app (map
      // keys, links, /weather/station/<id>, /api/stations/<id>/...), and it
      // wins even when a raw id is also present, so a raw id can never reach a
      // URL, a request or the page. Never computed here: opaque, API-provided.
      id: String(station.alias || station.id || station.stationId || station.code || 'unknown'),
      name: String(station.name || station.stationName || 'Unnamed Station'),
      status: normalizeStationStatus(station.status),
      location: station.location?.address || station.location || station.region,
      latitude: toNumber(
        station.latitude ??
        station.lat ??
        station.location?.latitude ??
        station.location?.lat,
      ),
      longitude: toNumber(
        station.longitude ??
        station.lng ??
        station.location?.longitude ??
        station.location?.lng,
      ),
      lastUpdatedAt: station.lastDataUpdate
        ? new Date(station.lastDataUpdate).toISOString()
        : station.lastUpdatedAt,
    }));
  }

  async getLatestObservations(stationId: string): Promise<StationObservation[]> {
    const response = await this.client.get<any>(
      `/stations/${encodeURIComponent(stationId)}/observations?limit=1`,
    );
    return this.observationRows(stationId, response, 'strict');
  }

  /**
   * The station's newest chain readings, newest first: the bare read (no query), which the backend answers
   * with its default window of up to 25 rows from the recent chain tail. The public edge admits exactly
   * this form and `limit=1`, nothing else. Only the station report page asks for it; map popups and
   * lists keep the one-row read.
   */
  async getRecentObservations(stationId: string): Promise<RecentObservationsWindow> {
    const response = await this.client.get<any>(
      `/stations/${encodeURIComponent(stationId)}/observations`,
    );
    const rows = this.observationRows(stationId, response, 'per-row');
    const sent = Array.isArray(response?.observations) ? response.observations.length : 0;
    // Rows dropped for an unreadable time could have been the newest ones.
    const dropped = Math.max(0, sent - rows.length);
    // Two separate signals: `partial` = the backend's chain-tail walk stopped early (call cap or deadline);
    // `dropped` = rows skipped here. Either means a newer reading may be missing, so nothing built on this
    // window may call a reading the newest; the page words them differently.
    return { rows, dropped, partial: response?.tail?.complete === false };
  }

  /**
   * 'strict' (the one-row read every existing caller uses): an unreadable time fails the read, as before.
   * 'per-row' (the report's window): an unreadable row is dropped on its own, but a window in which no row
   * is readable fails with STATION_OBSERVATIONS_UNREADABLE, so it is never shown as "no readings".
   */
  private observationRows(stationId: string, response: any, mode: 'strict' | 'per-row'): StationObservation[] {
    // The producer answers HTTP 200 with `unavailable: ['observations']` when
    // core4 is down and the database holds no rows. That is not an empty
    // history, so it must not be returned as one.
    if (Array.isArray(response.unavailable) && response.unavailable.includes('observations')) {
      throw new Error(STATION_OBSERVATIONS_NOT_LIVE);
    }
    // The report's window must not read a missing or malformed list as "no readings".
    if (mode === 'per-row' && !Array.isArray(response?.observations)) throw new Error(STATION_OBSERVATIONS_UNREADABLE);
    const rows = Array.isArray(response.observations) ? response.observations : [];
    const source = response.source === 'core4' ? 'chain' as const
      : response.source === 'backend-db' ? 'database' as const
        : undefined;

    const kept = mode === 'strict' ? rows : rows.filter((entry: any) => readableTimestamp(entry?.timestamp));
    if (mode === 'per-row' && rows.length > 0 && kept.length === 0) throw new Error(STATION_OBSERVATIONS_UNREADABLE);
    return kept.map((entry: any) => ({
      stationId,
      timestamp: requireTimestamp(entry.timestamp, `observation ${stationId}`),
      ...(source ? { source } : {}),
      temperatureC: toNumber(entry.temperatureC ?? entry.temperature),
      humidityPct: toNumber(entry.humidityPct ?? entry.humidity),
      pressureHpa: toNumber(entry.pressureHpa ?? entry.pressure),
      windSpeedMs: toNumber(entry.windSpeedMs ?? entry.windSpeed),
      windDirectionDeg: toNumber(entry.windDirectionDeg ?? entry.windDirection),
      rainRateMmHr: toNumber(entry.rainRateMmHr ?? entry.rainRate),
      uvIndex: toNumber(entry.uvIndex ?? entry.uv),
      pm25UgM3: toNumber(entry.pm25UgM3 ?? entry.pm25),
      // Chain observations carry the reveal's commit id and block height (backend#1280); a database
      // fallback row has neither, so no proof link is offered for it.
      ...(typeof entry.commitId === 'string' && /^[0-9a-f]{64}$/.test(entry.commitId) ? { commitId: entry.commitId } : {}),
      ...(Number.isSafeInteger(entry.height) && entry.height > 0 ? { height: entry.height } : {}),
    }));
  }

  async getStationQuality(stationId: string): Promise<StationQuality> {
    const response = await this.client.get<any>(
      `/stations/${encodeURIComponent(stationId)}/quality`,
    );

    if (Array.isArray(response.unavailable) && response.unavailable.includes('quality')) {
      throw new Error(STATION_QUALITY_NOT_LIVE);
    }

    // backend station-detail-routes.ts returns overall: null (and per-factor
    // score: null) when a quality row exists but its score is missing or not
    // numeric. That is "no live score yet", not a transport failure.
    const overall = toNumber(response.overall);
    if (overall === undefined) {
      throw new Error(STATION_QUALITY_NOT_LIVE);
    }

    const dimensions = Array.isArray(response.dimensions)
      ? response.dimensions.flatMap((dimension: any) => {
        const score = toNumber(dimension.score);
        if (score === undefined) return [];
        return [{
          key: String(dimension.key || dimension.id || 'unknown'),
          label: String(dimension.label || dimension.name || 'Unknown'),
          score,
          color: dimension.color,
        }];
      })
      : [];

    return {
      stationId,
      overall,
      dimensions,
    };
  }

  /**
   * Read-only owner-ledger projection. The only path the public edge admits is the alias form
   * GET /api/stations/st_<12hex>/ownership (no query); 404 STATION_NOT_REGISTERED surfaces as ApiError.
   */
  async getStationOwnership(stationId: string): Promise<StationOwnershipView> {
    const alias = toStationAlias(stationId);
    const response = await this.client.get<unknown>(`/stations/${encodeURIComponent(alias)}/ownership`);
    return normalizeStationOwnership(response);
  }

  async getSubmissionLog(stationId: string): Promise<StationSubmissionLogEntry[]> {
    const response = await this.client.get<any>(
      `/stations/${encodeURIComponent(stationId)}/submissions`,
    );
    const rows = Array.isArray(response.submissions) ? response.submissions : [];

    return rows.map((entry: any, index: number) => ({
      id: String(entry.id),
      stationId,
      timestamp: requireTimestamp(entry.createdAt, `submission ${entry.id ?? index}`),
      success: isSuccessfulSubmission(entry),
      summary: String(entry.chainStatus ?? entry.status),
      qualityScore: undefined,
      wrfEarned: undefined,
    }));
  }
}

/** The station report's window: its rows, and whether the backend's scan of recent blocks was cut short. */
export interface RecentObservationsWindow {
  rows: StationObservation[];
  /** Rows the backend sent that were left out for an unreadable time. */
  dropped: number;
  /** The backend's scan of recent blocks was cut short. */
  partial: boolean;
}

function readableTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function requireTimestamp(value: unknown, field: string): string {
  if (typeof value === 'string' && Number.isFinite(Date.parse(value))) return value;
  throw new Error(`${field} timestamp is unavailable`);
}

export const STATION_QUALITY_NOT_LIVE = 'STATION_QUALITY_NOT_LIVE';
export const STATION_OBSERVATIONS_NOT_LIVE = 'STATION_OBSERVATIONS_NOT_LIVE';
export const STATION_OBSERVATIONS_UNREADABLE = 'STATION_OBSERVATIONS_UNREADABLE';

// core4 contribution_status (native-chain launch_api routes/transactions.rs)
// emits these values; only these two mean the reveal was accepted on chain.
// Every other value (committed_pending_reveal, revealed_pending_attestation,
// reward_pending_quorum, attested_without_pending_records, not_found) is not
// yet a success.
const CORE4_ACCEPTED_STATUSES = new Set(['revealed_attested', 'reward_finalized']);

function isSuccessfulSubmission(entry: any): boolean {
  if (typeof entry.chainStatus === 'string') {
    return CORE4_ACCEPTED_STATUSES.has(entry.chainStatus);
  }
  // backend sends chainStatus: null when core4 could not be reached; fall back
  // to the backend's own commitment row.
  return entry.status === 'revealed';
}

function unwrapStations(response: unknown): unknown[] {
  if (response && typeof response === 'object' && Array.isArray((response as { stations?: unknown }).stations)) {
    return (response as { stations: unknown[] }).stations;
  }
  throw new Error('weather stations response has no stations list');
}

export default WeatherService;
