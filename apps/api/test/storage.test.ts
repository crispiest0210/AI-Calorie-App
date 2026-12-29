/** The Supabase Storage adapter, against a recorded fake of its REST API. */
import { describe, expect, it, vi } from 'vitest';
import { MAX_IMAGE_BYTES, MemoryImageStore, SUPABASE_UPLOAD_URL_TTL_MS, SupabaseImageStore } from '../src/storage';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

function fakeFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const call = {
      url: String(input),
      method: init.method ?? 'GET',
      headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body as string | undefined,
    };
    calls.push(call);
    return respond(call);
  }) as typeof globalThis.fetch;
  return { calls, fetch };
}

const OPTIONS = { url: 'https://proj.supabase.co/', serviceKey: 'service-key', bucket: 'meal-photos' };
const PATH = 'user-1/analysis-1.jpg';

describe('SupabaseImageStore', () => {
  it('falls back to the global fetch when none is injected', async () => {
    const { calls, fetch } = fakeFetch(() => Response.json({ url: '/object/upload/sign/meal-photos/user-1/analysis-1.jpg?token=t' }));
    vi.stubGlobal('fetch', fetch);
    try {
      await new SupabaseImageStore(OPTIONS).createUploadUrl(PATH);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('POST');
  });

  it('asks for a signed upload URL with the service key and returns an absolute one', async () => {
    const { calls, fetch } = fakeFetch(() => Response.json({ url: '/object/upload/sign/meal-photos/user-1/analysis-1.jpg?token=t' }));
    const before = Date.now();
    const signed = await new SupabaseImageStore({ ...OPTIONS, fetch }).createUploadUrl(PATH);

    expect(calls[0]).toMatchObject({
      url: 'https://proj.supabase.co/storage/v1/object/upload/sign/meal-photos/user-1/analysis-1.jpg',
      method: 'POST',
      headers: { authorization: 'Bearer service-key', apikey: 'service-key' },
    });
    expect(signed.uploadUrl).toBe('https://proj.supabase.co/storage/v1/object/upload/sign/meal-photos/user-1/analysis-1.jpg?token=t');
    expect(Date.parse(signed.expiresAt) - before).toBeGreaterThanOrEqual(SUPABASE_UPLOAD_URL_TTL_MS - 1000);
  });

  it('reads an object back with its media type', async () => {
    const { calls, fetch } = fakeFetch(() => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } }));
    const image = await new SupabaseImageStore({ ...OPTIONS, fetch }).read(PATH);
    expect(calls[0]!.url).toBe('https://proj.supabase.co/storage/v1/object/authenticated/meal-photos/user-1/analysis-1.jpg');
    expect(image.mediaType).toBe('image/png');
    expect([...image.bytes]).toEqual([1, 2, 3]);
  });

  it('refuses a photo over 5 MB, by its declared length or by the bytes received', async () => {
    const declared = fakeFetch(() => new Response(new Uint8Array([1]), { headers: { 'content-length': String(MAX_IMAGE_BYTES + 1) } }));
    await expect(new SupabaseImageStore({ ...OPTIONS, fetch: declared.fetch }).read(PATH)).rejects.toMatchObject({ code: 'validation_failed' });
    const actual = fakeFetch(() => new Response(new Uint8Array(MAX_IMAGE_BYTES + 1)));
    await expect(new SupabaseImageStore({ ...OPTIONS, fetch: actual.fetch }).read(PATH)).rejects.toMatchObject({ code: 'validation_failed' });
    const exact = fakeFetch(() => new Response(new Uint8Array(MAX_IMAGE_BYTES)));
    expect((await new SupabaseImageStore({ ...OPTIONS, fetch: exact.fetch }).read(PATH)).bytes.byteLength).toBe(MAX_IMAGE_BYTES);
  });

  it('reports webp as webp and anything else, or no content type, as jpeg', async () => {
    const read = async (headers: Record<string, string>) => {
      const { fetch } = fakeFetch(() => new Response(new Uint8Array([1]), { headers }));
      return (await new SupabaseImageStore({ ...OPTIONS, fetch }).read(PATH)).mediaType;
    };
    expect(await read({ 'content-type': 'image/webp' })).toBe('image/webp');
    expect(await read({ 'content-type': 'application/octet-stream' })).toBe('image/jpeg');
    expect(await read({})).toBe('image/jpeg');
  });

  it('joins a signed URL without a leading slash, and rejects a response with no URL', async () => {
    const bare = fakeFetch(() => Response.json({ url: 'object/upload/sign/meal-photos/x.jpg?token=t' }));
    const signed = await new SupabaseImageStore({ ...OPTIONS, fetch: bare.fetch }).createUploadUrl(PATH);
    expect(signed.uploadUrl).toBe('https://proj.supabase.co/storage/v1/object/upload/sign/meal-photos/x.jpg?token=t');

    const empty = fakeFetch(() => Response.json({}));
    await expect(new SupabaseImageStore({ ...OPTIONS, fetch: empty.fetch }).createUploadUrl(PATH)).rejects.toMatchObject({
      code: 'upstream_unavailable',
    });
  });

  it('treats a missing object as not found rather than an outage', async () => {
    const { fetch } = fakeFetch(() => new Response('{}', { status: 404 }));
    await expect(new SupabaseImageStore({ ...OPTIONS, fetch }).read(PATH)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('removes many objects in one call', async () => {
    const { calls, fetch } = fakeFetch(() => Response.json([]));
    await new SupabaseImageStore({ ...OPTIONS, fetch }).remove([PATH, 'user-1/analysis-2.jpg']);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url: 'https://proj.supabase.co/storage/v1/object/meal-photos', method: 'DELETE' });
    expect(JSON.parse(calls[0]!.body!)).toEqual({ prefixes: [PATH, 'user-1/analysis-2.jpg'] });
  });

  it('makes no call for nothing to remove', async () => {
    const { calls, fetch } = fakeFetch(() => Response.json([]));
    await new SupabaseImageStore({ ...OPTIONS, fetch }).remove([]);
    expect(calls).toHaveLength(0);
  });

  it('reports a refusal or an unreachable store as upstream_unavailable, without echoing the body', async () => {
    const refused = fakeFetch(() => new Response(`no access to ${PATH}`, { status: 403 }));
    const error = await new SupabaseImageStore({ ...OPTIONS, fetch: refused.fetch }).remove([PATH]).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'upstream_unavailable' });
    expect(String((error as Error).message)).not.toContain(PATH);

    const down = fakeFetch(() => {
      throw new TypeError('fetch failed');
    });
    await expect(new SupabaseImageStore({ ...OPTIONS, fetch: down.fetch }).remove([PATH])).rejects.toMatchObject({
      code: 'upstream_unavailable',
    });
  });
});

describe('MemoryImageStore', () => {
  it('reads back what was put, reports a missing object as not found, and removes objects', async () => {
    const store = new MemoryImageStore();
    store.put('a/1.jpg', new Uint8Array([1, 2]), 'image/webp');
    await expect(store.read('a/1.jpg')).resolves.toMatchObject({ mediaType: 'image/webp' });
    await expect(store.read('a/2.jpg')).rejects.toMatchObject({ code: 'not_found' });
    await store.remove(['a/1.jpg', 'a/never.jpg']);
    await expect(store.read('a/1.jpg')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('fails every call with upstream_unavailable while it is set to fail', async () => {
    const store = new MemoryImageStore();
    store.put('a/1.jpg', new Uint8Array([1]));
    store.failing = true;
    await expect(store.read('a/1.jpg')).rejects.toMatchObject({ code: 'upstream_unavailable' });
    await expect(store.remove(['a/1.jpg'])).rejects.toMatchObject({ code: 'upstream_unavailable' });
    await expect(store.createUploadUrl('a/2.jpg')).rejects.toMatchObject({ code: 'upstream_unavailable' });
    expect(store.objects.has('a/1.jpg')).toBe(true);
  });
});
