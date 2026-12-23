/* global ReadableStream, DOMException */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ApiErrorCode } from '../../../utils/apiError';
import { ApiClient } from '../client';

describe('ApiClient', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  it('throws a typed service unavailable error when base URL is missing', async () => {
    const client = new ApiClient({ baseUrl: '' });

    await expect(client.get('/health')).rejects.toMatchObject({
      code: ApiErrorCode.SERVICE_UNAVAILABLE,
    });
  });

  it('unwraps standard envelope responses', async () => {
    const client = new ApiClient({ baseUrl: 'https://api.example.com' });
    const response = new Response(
      JSON.stringify({ success: true, data: { ok: true } }),
      { status: 200 },
    );

    global.fetch.mockResolvedValue(response);

    await expect(client.get('/health')).resolves.toEqual({ ok: true });
  });

  it('retries recoverable GET failures', async () => {
    const client = new ApiClient({ baseUrl: 'https://api.example.com', retries: 1 });

    global.fetch
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { status: 'ok' } }), {
          status: 200,
        }),
      );

    const data = await client.get('/status');

    expect(data.status).toBe('ok');
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  describe('the time limit covers the body, not only the headers', () => {
    /** Headers arrive at once; the body never does. As in a browser, an abort ends the read. */
    const stalledBody = status => async (_url, { signal }) => new Response(new ReadableStream({
      start(controller) { signal.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError'))); },
    }), { status });
    const settledWithin = (promise, ms) => Promise.race([
      promise.then(value => ({ value }), error => ({ error })),
      new Promise(resolve => setTimeout(() => resolve('still waiting'), ms)),
    ]);

    it.each([200, 400, 503])('a POST answered %i with a stalled body times out, once and with no status', async status => {
      global.fetch.mockImplementation(stalledBody(status));
      const client = new ApiClient({ baseUrl: 'https://api.example.com', timeoutMs: 30 });
      const result = await settledWithin(client.post('/send', {}), 1000);
      expect(result.error).toMatchObject({ code: ApiErrorCode.TIMEOUT, status: 0 });
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(global.fetch.mock.calls[0][1].signal.aborted).toBe(true);
    });

    it('a GET with a stalled body is tried again', async () => {
      global.fetch.mockImplementationOnce(stalledBody(200)).mockResolvedValueOnce(new Response('{"nonce":"8"}'));
      const client = new ApiClient({ baseUrl: 'https://api.example.com', timeoutMs: 30, retries: 1 });
      expect(await settledWithin(client.get('/nonce'), 2000)).toEqual({ value: { nonce: '8' } });
    });

    it('an answer in time leaves no timer behind', async () => {
      const clear = jest.spyOn(global, 'clearTimeout');
      global.fetch.mockResolvedValue(new Response('{"ok":true}'));
      await new ApiClient({ baseUrl: 'https://api.example.com' }).get('/health');
      expect(clear).toHaveBeenCalledTimes(1);
      expect(global.fetch.mock.calls[0][1].signal.aborted).toBe(false);
      clear.mockRestore();
    });
  });
});
