/** isTransientStatus: which HTTP statuses mean "try again", not "you're rejected". */
import { isTransientStatus } from '@/auth/status';

describe('isTransientStatus', () => {
  it.each([500, 502, 503, 504, 599, 408, 429])('treats %i as transient', (status) => {
    expect(isTransientStatus(status)).toBe(true);
  });

  it.each([200, 400, 401, 403, 404, 422, 499])('treats %i as a real answer', (status) => {
    expect(isTransientStatus(status)).toBe(false);
  });
});
