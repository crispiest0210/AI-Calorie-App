/** An unexpected error is logged by name, message and stack, never as a whole object with its extra fields. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startHarness, USER_A, type Harness } from './harness';

class LeakyError extends Error {
  readonly raw = 'RAW-MODEL-TEXT-SECRET';
}

let h: Harness;

beforeAll(async () => {
  h = await startHarness({
    fetchBarcode: async () => {
      throw new LeakyError('upstream blew up');
    },
  });
});
afterAll(async () => {
  await h.stop();
});

describe('unhandled errors', () => {
  it('answer 500 and log no field beyond the message and stack', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await h.request(USER_A, '/v1/foods/barcode/0123456789012');
    const logged = spy.mock.calls.flat().map(String).join('\n');
    spy.mockRestore();
    expect(response.status).toBe(500);
    expect(logged).toContain('upstream blew up');
    expect(logged).not.toContain('RAW-MODEL-TEXT-SECRET');
  });
});
