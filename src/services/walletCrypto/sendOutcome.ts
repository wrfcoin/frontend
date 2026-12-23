import { beginSend } from './pendingSend';
import { whileSending } from './sendInProgress';

/**
 * What a failed send means. A signed transfer is posted once, and only an answer that refuses it proves
 * it was not taken. A timeout, a lost reply, a gateway error or a reply with no identifier proves nothing.
 * Same rule as the phone app's `sendDefinitelyRefused`.
 */

/** Shown for every send whose result is not known. */
export const UNCLEAR_SEND_MESSAGE = 'This may have gone through. Do not send again yet.';

/** The post was made and its result is not known. Any other error from a submit means nothing was sent. */
export class SendUnclearError extends Error {
  constructor() { super(UNCLEAR_SEND_MESSAGE); this.name = 'SendUnclearError'; }
}

/** 503 answers given before the transfer is handed on, or by the node instead of taking it. */
const REFUSED_503 = new Set(['FEATURE_NOT_ACTIVE', 'CORE4_CONTRIBUTOR_CREDENTIAL_UNCONFIGURED', 'TRANSFER_FEE_UNAVAILABLE']);

export function sendDefinitelyRefused(error: unknown): boolean {
  const { status, details } = (error ?? {}) as { status?: unknown; details?: { code?: unknown; success?: unknown } };
  if (typeof status !== 'number') return false;
  if (status === 503) return typeof details?.code === 'string' && REFUSED_503.has(details.code);
  if (status === 501) return true; // the relay does not serve this kind of transfer
  // 409: the node already holds a transfer with this number, maybe this one. 408: no answer in time.
  if (status === 408 || status === 409) return false;
  // ApiClient reports an accepted reply that says success:false as status 400; that is not a refusal status.
  if (details?.success === false) return false;
  return status >= 400 && status < 500;
}

/**
 * Runs the one post of a transfer signed by `from` with `nonce` and returns its identifier. The send is saved
 * first (see pendingSend.ts); this throws SendWaitsError, and posts nothing, while an earlier one is waiting.
 */
export async function postSignedTransfer({ from, nonce }: { from: string; nonce: string }, post: () => Promise<{ hash?: unknown } | undefined>): Promise<string> {
  const pending = beginSend(from, nonce);
  let hash: unknown;
  try {
    hash = (await whileSending(post))?.hash;
  } catch (error) {
    if (sendDefinitelyRefused(error)) { pending.refused(); throw error; }
    throw new SendUnclearError();
  }
  if (typeof hash !== 'string' || !hash) throw new SendUnclearError();
  pending.accepted();
  return hash;
}
