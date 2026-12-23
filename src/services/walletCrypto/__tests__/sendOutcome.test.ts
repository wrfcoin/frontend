/** @jest-environment jsdom */
import { beforeEach, describe, expect, it } from '@jest/globals';
import ApiError, { ApiErrorCode } from '../../../utils/apiError';
import { postSignedTransfer, SendUnclearError, UNCLEAR_SEND_MESSAGE } from '../sendOutcome';
import { readPendingSend } from '../pendingSend';

const reply = (status: number, code?: string) => new ApiError('x', status, undefined, code ? { code } : undefined);
const by = { from: '0x' + '1'.repeat(40), nonce: '7' };
beforeEach(() => localStorage.clear());
const outcome = async (error: unknown) => postSignedTransfer(by, async () => { throw error; }).catch(e => e);

describe('result of the one post of a signed transfer', () => {
  it('returns the identifier of an accepted transfer', async () => {
    await expect(postSignedTransfer(by, async () => ({ hash: 'id-1' }))).resolves.toBe('id-1');
    expect(readPendingSend(by.from)).toMatchObject({ nonce: '7', state: 'accepted' });
  });

  it.each([
    ['a timeout', new ApiError('Request timed out', 0, ApiErrorCode.TIMEOUT)],
    ['a lost connection', new TypeError('Failed to fetch')],
    ['a 408', reply(408)],
    ['a 409 for a number the node already holds', reply(409, 'REPLAY_REJECTED')],
    ['a 500', reply(500)],
    ['a 502', reply(502, 'UPSTREAM_ERROR')],
    ['a 503 with no answer from the node', reply(503, 'CORE4_UNAVAILABLE')],
    ['a 503 with no code', reply(503)],
    ['a 504', reply(504)],
    ['a 2xx that says success:false', new ApiError('x', 400, undefined, { success: false })],
  ])('%s is unclear', async (_name, error) => {
    const e = await outcome(error);
    expect(e).toBeInstanceOf(SendUnclearError);
    expect(e.message).toBe(UNCLEAR_SEND_MESSAGE);
    expect(readPendingSend(by.from)).toMatchObject({ nonce: '7', state: 'posted' });
  });

  it.each([undefined, {}, { hash: '' }, { hash: null }])('an accepted reply without an identifier (%p) is unclear', async body => {
    await expect(postSignedTransfer(by, async () => body)).rejects.toBeInstanceOf(SendUnclearError);
  });

  it.each([
    [503, 'FEATURE_NOT_ACTIVE'], [503, 'CORE4_CONTRIBUTOR_CREDENTIAL_UNCONFIGURED'], [503, 'TRANSFER_FEE_UNAVAILABLE'],
    [501, 'NOT_WIRED'], [400, 'AUTHORIZATION_INVALID'], [400, 'TRANSACTION_REJECTED'], [401, undefined], [404, undefined],
    [413, 'PAYLOAD_TOO_LARGE'], [422, 'SEND_ALLOWLIST_DESTINATION_REFUSED'], [429, 'RATE_LIMITED'],
  ] as const)('%s %s is a clear refusal and is passed on unchanged', async (status, code) => {
    const error = reply(status, code);
    expect(await outcome(error)).toBe(error);
    expect(readPendingSend(by.from)).toBeNull();
  });
});
