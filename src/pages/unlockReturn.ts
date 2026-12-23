import { STATION_SETUP_PATH } from '../config/setupPaths';

/**
 * Where wallet setup returns after the 12-word wallet is unlocked. Passed in router state (never a URL
 * parameter) and checked against a fixed list, so it cannot send anyone to another site or an arbitrary path.
 * The one friend challenge or duel a visitor was invited to is also allowed, by its exact shape.
 */
export const UNLOCK_RETURN_PATHS = [STATION_SETUP_PATH, '/wallet', '/forecast/new', '/competitions#duels', '/competitions#challenges'] as const;
const INVITATION = /^\/(challenges\/[A-Z0-9]{4}-[A-Z0-9]{4}|duels\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
export type UnlockReturnPath = typeof UNLOCK_RETURN_PATHS[number] | `/challenges/${string}` | `/duels/${string}`;

/** Router state that brings the visitor back to `path` after setup. */
export const unlockReturnTo = (path: UnlockReturnPath) => ({ returnTo: path });

export const UNLOCK_RETURN_STATE = {
  connectStation: unlockReturnTo(STATION_SETUP_PATH),
  wallet: unlockReturnTo('/wallet'),
  forecastNew: unlockReturnTo('/forecast/new'),
} as const;

/** The allowed return path in `state`, or null. */
export function unlockReturnPath(state: unknown): UnlockReturnPath | null {
  const value = (state as { returnTo?: unknown } | null | undefined)?.returnTo;
  if (typeof value !== 'string') return null;
  return (UNLOCK_RETURN_PATHS as readonly string[]).includes(value) || INVITATION.test(value) ? value as UnlockReturnPath : null;
}
