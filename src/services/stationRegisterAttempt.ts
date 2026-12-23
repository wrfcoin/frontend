import { FEATURES } from '../config/features';
import type { MyStationsList, RegisterStationRequest, RegisterStationResult } from './apiClient/stationRegistrationService';

/**
 * Registering a station when the answer gets lost. The request may have worked, so before anything is sent
 * again the owner's own station list is read: a station that is new on it, with the name just sent, is the
 * one from the lost request. (The server also answers a repeated request with the station it already made.)
 */

export const STATION_UNCLEAR_MESSAGE =
  'We got no clear answer. Your station may already be registered. Wait a minute, then try again: we look at your station list first.';
export const STATION_UNCLEAR_NO_LIST_MESSAGE =
  'We got no clear answer. Your station may already be registered. Wait a minute, then try again.';
export const STATION_LIKELY_DONE_MESSAGE =
  'This station is already registered, most likely by your first try. You do not need to register it again.';

/** The result is not known; `likelyDone` when the server then said the device is already registered. */
export class StationUnclearError extends Error {
  constructor(message: string, readonly likelyDone = false) { super(message); this.name = 'StationUnclearError'; }
}

export type StationOutcome = { kind: 'registered'; result: RegisterStationResult } | { kind: 'found'; name: string };

interface StationService {
  registerStation(request: RegisterStationRequest): Promise<RegisterStationResult>;
  getMyStations(): Promise<MyStationsList>;
}

/** No answer, a gateway or server error, or an accepted reply that named no station. */
export function stationAnswerUnclear(error: unknown): boolean {
  const { status, message } = (error ?? {}) as { status?: unknown; message?: unknown };
  if (typeof status !== 'number') return true;
  // Refusals the server gives before it writes anything.
  if (status === 501 || (status === 503 && message === 'SERVICE_UNAVAILABLE')) return false;
  return status === 0 || status === 408 || status >= 500;
}

/** The refusal for a device already bound to a station (409 MAC_TAKEN). */
export function isMacTakenError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: unknown; message?: unknown; details?: { error?: unknown } };
  return e.status === 409 && (e.message === 'MAC_TAKEN' || e.details?.error === 'MAC_TAKEN');
}

/** A slow server may still be working when the first look comes too early. */
export const SECOND_LOOK_MS = 4_000;

/** One filled-in form: keep the same object for every try of it. */
export class StationRegisterAttempt {
  /** The list before the first try; null when it could not be read. */
  private before: Set<string> | null = null;

  private unclear = false;

  constructor(private readonly service: StationService) {}

  async submit(request: RegisterStationRequest): Promise<StationOutcome> {
    const { name } = request;
    if (!this.unclear) {
      this.before = FEATURES.myStations
        ? await this.service.getMyStations().then(list => new Set(list.stations.map(s => s.alias)), () => null)
        : null;
    } else if (await this.arrived(name)) return { kind: 'found', name };
    try {
      const result = await this.service.registerStation(request);
      this.unclear = false;
      return { kind: 'registered', result };
    } catch (error) {
      const macTakenNow = this.unclear && isMacTakenError(error);
      if (!macTakenNow && !stationAnswerUnclear(error)) throw error;
      this.unclear = true;
      if (await this.arrived(name)) return { kind: 'found', name };
      if (macTakenNow) throw new StationUnclearError(STATION_LIKELY_DONE_MESSAGE, true);
      if (this.before) {
        await new Promise(resolve => setTimeout(resolve, SECOND_LOOK_MS));
        if (await this.arrived(name)) return { kind: 'found', name };
      }
      throw new StationUnclearError(this.before ? STATION_UNCLEAR_MESSAGE : STATION_UNCLEAR_NO_LIST_MESSAGE);
    }
  }

  /** True only for a station that was not there before the first try. */
  private async arrived(name: string): Promise<boolean> {
    const { before } = this;
    if (!before) return false;
    try {
      return (await this.service.getMyStations()).stations.some(s => !before.has(s.alias) && s.name === name.trim());
    } catch { return false; }
  }
}
