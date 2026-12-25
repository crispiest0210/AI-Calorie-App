import { describe, expect, it, vi } from 'vitest';
import { HttpTransport, SyncError } from '../src/sync/transport';

function problem(status: number, code: string, title = 'nope'): Response {
  return new Response(JSON.stringify({ type: 'about:blank', title, status, code }), { status });
}

function transport(fetchImpl: typeof fetch, token: string | null = 'tok') {
  return new HttpTransport({
    baseUrl: 'https://api.test',
    getToken: async () => token,
    appVersion: '1.2.3',
    timeoutMs: 20,
    fetchImpl,
  });
}

async function kindOf(promise: Promise<unknown>): Promise<SyncError> {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(SyncError);
  return error as SyncError;
}

describe('HttpTransport', () => {
  it('fails with an auth error before any request when signed out', async () => {
    const fetchImpl = vi.fn();
    const error = await kindOf(transport(fetchImpl as unknown as typeof fetch, null).pull(0));
    expect(error.kind).toBe('auth');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('reports a thrown non-Error value as offline', async () => {
    const error = await kindOf(transport((async () => { throw 'down'; }) as unknown as typeof fetch).pull(0));
    expect(error.kind).toBe('offline');
  });

  it('uses the global fetch when no fetchImpl is given', async () => {
    const globalFetch = vi.fn(async () => new Response(JSON.stringify({ changes: [], nextCursor: 1, hasMore: false })));
    vi.stubGlobal('fetch', globalFetch);
    try {
      const plain = new HttpTransport({ baseUrl: 'https://api.test', getToken: async () => 'tok', appVersion: '1.2.3' });
      await expect(plain.pull(0)).resolves.toMatchObject({ nextCursor: 1 });
      expect(globalFetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sends the bearer token, app version and cursor, and parses the response', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ changes: [], nextCursor: 7, hasMore: false })));
    const result = await transport(fetchImpl as unknown as typeof fetch).pull(5);
    expect(result).toEqual({ changes: [], nextCursor: 7, hasMore: false });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/v1/sync/pull?cursor=5');
    expect(init.headers).toMatchObject({ authorization: 'Bearer tok', 'X-App-Version': '1.2.3' });
  });

  it.each([
    [401, 'unauthorized', 'auth'],
    [422, 'validation_failed', 'validation'],
    [410, 'sync_cursor_expired', 'cursor_expired'],
    [426, 'upgrade_required', 'upgrade_required'],
    [429, 'rate_limited', 'server'],
  ])('maps %i %s to %s', async (status, code, kind) => {
    const error = await kindOf(transport((async () => problem(status, code, 'why')) as typeof fetch).pull(0));
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
    expect(error.message).toBe('why');
  });

  it('posts the batch as JSON with its idempotency key and parses the reply', async () => {
    const id = '0190a0a0-0000-7000-8000-000000000001';
    const reply = { assigned: [{ table: 'water_entry', id, serverRev: 4 }], cursor: 9 };
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(reply)));
    const result = await transport(fetchImpl as unknown as typeof fetch).push({ changes: [] }, 'key-1');
    expect(result).toEqual(reply);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/v1/sync/push');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ changes: [] });
    expect(init.headers).toMatchObject({ authorization: 'Bearer tok', 'idempotency-key': 'key-1', 'content-type': 'application/json' });
  });

  it('rejects a push reply of the wrong shape as a server error', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ assigned: 'nope' }))) as typeof fetch;
    expect((await kindOf(transport(fetchImpl).push({ changes: [] }, 'k'))).kind).toBe('server');
  });

  it('treats a non-problem error body as a generic server error', async () => {
    const error = await kindOf(transport((async () => new Response('<html>', { status: 502 })) as typeof fetch).pull(0));
    expect(error).toMatchObject({ kind: 'server', status: 502, message: 'server returned 502' });
  });

  it('turns an unreadable or wrongly shaped 200 body into a server error without raw parser text', async () => {
    const notJson = await kindOf(transport((async () => new Response('<html>')) as typeof fetch).pull(0));
    expect(notJson).toMatchObject({ kind: 'server', status: 200, message: 'the server sent an unreadable response' });
    const wrongShape = await kindOf(transport((async () => new Response('{"changes":"x"}')) as typeof fetch).pull(0));
    expect(wrongShape).toMatchObject({ kind: 'server', status: 200, message: 'the server sent an unexpected response' });
  });

  it('reports offline for network failures and timeout for aborts', async () => {
    const offline = await kindOf(transport((async () => { throw new TypeError('fail'); }) as typeof fetch).pull(0));
    expect(offline.kind).toBe('offline');

    const hang = ((_url: string, init: RequestInit) =>
      new Promise((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      })) as unknown as typeof fetch;
    const timeout = await kindOf(transport(hang).pull(0));
    expect(timeout.kind).toBe('timeout');
  });

  it('times out when the headers arrive but the body stalls', async () => {
    const stalled = ((_url: string, init: RequestInit) =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          new Promise((_, reject) => {
            init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
          }),
      })) as unknown as typeof fetch;
    const error = await kindOf(transport(stalled).pull(0));
    expect(error.kind).toBe('timeout');
  });
});
