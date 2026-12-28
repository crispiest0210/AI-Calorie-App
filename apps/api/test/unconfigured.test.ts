/** Photo analysis without storage or a model is a 502 problem, and an unexpected failure is a bare 500. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { AUTH, startHarness, USER_A, type Harness } from './harness';

let h: Harness;

beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.stop();
});

describe('photo analysis not configured', () => {
  it('refuses an upload URL and a run with upstream_unavailable', async () => {
    const upload = await h.request(USER_A, '/v1/photos/upload-url', { method: 'POST' });
    expect(upload.status).toBe(502);
    expect(((await upload.json()) as { code: string }).code).toBe('upstream_unavailable');

    const run = await h.request(USER_A, '/v1/photo-analyses/33333333-3333-4333-8333-333333333333/run', { method: 'POST' });
    expect(run.status).toBe(502);
    expect(((await run.json()) as { code: string }).code).toBe('upstream_unavailable');
  });
});

describe('unexpected failures', () => {
  it('answer a generic server_error without leaking the cause', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = { connect: () => Promise.reject(new Error('secret-host:5432 refused')) } as never;
    const app = createApp({ pool: broken, auth: AUTH });
    const response = await app.request('/v1/sync/pull', { headers: { authorization: `Bearer ${await h.tokenFor(USER_A)}` } });
    const text = await response.text();
    log.mockRestore();
    expect(response.status).toBe(500);
    expect(text).toContain('server_error');
    expect(text).not.toContain('secret-host');
  });
});
