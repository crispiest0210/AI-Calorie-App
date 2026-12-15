/** A declared body over the cap is refused with 413 before it is read. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_BODY_BYTES } from '../src/app';
import { startHarness, USER_A, type Harness } from './harness';

let h: Harness;

beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.stop();
});

describe('request body limit', () => {
  it('refuses an oversized push with a 413 problem', async () => {
    const response = await h.request(USER_A, '/v1/sync/push', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': String(MAX_BODY_BYTES + 1) },
      body: '{}',
    });
    expect(response.status).toBe(413);
    expect(((await response.json()) as { code: string }).code).toBe('payload_too_large');
  });

  it('still accepts a small body', async () => {
    const response = await h.request(USER_A, '/v1/photo-analyses/55555555-5555-4555-8555-555555555551/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(response.status).toBe(422);
  });
});
