import { useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { readJwtSubject } from '../../services/apiClient/stationRegistrationService';
import { getAuthToken, subscribeAuthToken } from '../../services/authTokenStore';
import { readArchiveConsent, type ArchiveConsentState } from '../../services/walletCrypto/stationArchiveConsent';
import ApiError from '../../utils/apiError';

/**
 * The owner's archive answer and notice, or null when there is nothing to show. Same request rules as
 * useStationReadingCheck: asked only for the owner with a wallet session, bound to that session and not kept.
 *
 * 401, 403 and 404 (off here), and "the notice is not final yet", mean null. Any other failure is 'unavailable', so
 * an owner who once said yes is never left thinking there is nothing to stop.
 */
export function useStationArchiveConsent(stationId: string, isOwner: boolean) {
  const token = useSyncExternalStore(subscribeAuthToken, getAuthToken, getAuthToken);
  const subject = token ? readJwtSubject(token) : null;
  const enabled = isOwner && Boolean(stationId) && Boolean(subject);
  const query = useQuery({
    queryKey: ['weather', 'archive-consent', stationId, subject ?? ''] as const,
    queryFn: async (): Promise<ArchiveConsentState | 'unavailable' | null> => {
      try {
        const state = await readArchiveConsent(stationId);
        // Bound to the signed-in wallet: an answer for another owner is not this visitor's to see.
        return state.needsNewId || state.sign.ownerAddress === subject?.toLowerCase() ? state : 'unavailable';
      } catch (error) {
        const off = error instanceof ApiError && ([401, 403, 404].includes(error.status) || error.details?.code === 'NOTICE_NOT_FINAL');
        return off ? null : 'unavailable';
      }
    },
    enabled,
    retry: false,
    // Never under a person who is reading or signing: it is read again only after an answer was sent.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
  return { state: enabled ? query.data ?? null : null, reload: query.refetch };
}
