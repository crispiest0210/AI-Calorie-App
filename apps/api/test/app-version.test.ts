/** An app older than the configured minimum is refused with 426 before auth work. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertValidMinAppVersion, isOlderVersion } from '../src/app';
import { startHarness, USER_A, type Harness } from './harness';

let h: Harness;

beforeAll(async () => {
  h = await startHarness({ minAppVersion: '1.2.0' });
});
afterAll(async () => {
  await h.stop();
});

describe('isOlderVersion', () => {
  it('compares dotted numbers numerically', () => {
    expect(isOlderVersion('1.1.9', '1.2.0')).toBe(true);
    expect(isOlderVersion('1.10.0', '1.2.0')).toBe(false);
    expect(isOlderVersion('1.2', '1.2.0')).toBe(false);
    expect(isOlderVersion('1.2.0', '1.2.0')).toBe(false);
    expect(isOlderVersion('beta', '1.2.0')).toBe(false);
  });

  it('treats a missing trailing part as zero in both directions', () => {
    expect(isOlderVersion('1.2', '1.2.1')).toBe(true);
    expect(isOlderVersion('1.2.1', '1.2')).toBe(false);
    expect(isOlderVersion(' 1.1 ', '1.2')).toBe(true);
  });

  it('never calls a version older when the minimum cannot be parsed', () => {
    expect(isOlderVersion('1.0.0', 'v2')).toBe(false);
    expect(isOlderVersion('1.0.0', '')).toBe(false);
  });
});

describe('assertValidMinAppVersion', () => {
  it('accepts an unset, empty or dotted-number minimum', () => {
    expect(() => assertValidMinAppVersion(undefined)).not.toThrow();
    expect(() => assertValidMinAppVersion('')).not.toThrow();
    expect(() => assertValidMinAppVersion('1.2.0')).not.toThrow();
  });

  it('refuses a minimum that would silently disable the gate', () => {
    expect(() => assertValidMinAppVersion('v1.2')).toThrow(/MIN_APP_VERSION/);
    expect(() => assertValidMinAppVersion('latest')).toThrow(/MIN_APP_VERSION/);
  });
});

describe('app version gate', () => {
  const get = (version?: string) =>
    h.request(USER_A, '/v1/sync/pull?since=0', { headers: version ? { 'x-app-version': version } : {} });

  it('answers an outdated app with a 426 problem', async () => {
    const response = await get('1.1.0');
    expect(response.status).toBe(426);
    expect(((await response.json()) as { code: string }).code).toBe('upgrade_required');
  });

  it('lets current and unlabelled clients through', async () => {
    expect((await get('1.2.0')).status).not.toBe(426);
    expect((await get()).status).not.toBe(426);
  });
});
