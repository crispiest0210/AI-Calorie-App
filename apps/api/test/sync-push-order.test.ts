import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { withUser } from '../src/db';
import { push } from '../src/routes/sync';
import { startHarness, USER_A, USER_B, type Harness } from './harness';

const waterRow = (n: number) => ({
  table: 'water_entry' as const,
  row: {
    id: `55555555-5555-4555-8555-${String(n).padStart(12, '0')}`,
    updatedAt: 1_789_000_000_000 + n,
    deletedAt: null,
    localDate: '2026-09-20',
    loggedAt: 1_789_000_000_000 + n,
    amountMl: 250,
  },
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Audit AUD-006: revisions from the global sequence must reach commit in order per user. */
describe('sync push ordering', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.stop();
  });
  beforeEach(async () => {
    await h.reset();
  });

  it("makes a user's second push wait for the first to commit, so its revisions come after", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let firstHolding!: () => void;
    const holding = new Promise<void>((resolve) => (firstHolding = resolve));

    const first = withUser(h.pool, USER_A, async (sql) => {
      const res = await push(sql, USER_A, { changes: [waterRow(1)] });
      firstHolding();
      await gate; // still uncommitted
      return res;
    });
    await holding;

    let secondDone = false;
    const second = withUser(h.pool, USER_A, (sql) => push(sql, USER_A, { changes: [waterRow(2)] })).then((res) => {
      secondDone = true;
      return res;
    });
    await sleep(200);
    const doneWhileHeld = secondDone;
    release(); // always let go, so a failure here cannot hang teardown
    expect(doneWhileHeld).toBe(false);
    const [a, b] = await Promise.all([first, second]);
    expect(b.assigned[0]!.serverRev).toBeGreaterThan(a.assigned[0]!.serverRev);
  });

  it("does not make one user's push wait on another's", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let firstHolding!: () => void;
    const holding = new Promise<void>((resolve) => (firstHolding = resolve));

    const first = withUser(h.pool, USER_A, async (sql) => {
      await push(sql, USER_A, { changes: [waterRow(3)] });
      firstHolding();
      await gate;
    });
    await holding;

    const other = await withUser(h.pool, USER_B, (sql) => push(sql, USER_B, { changes: [waterRow(4)] })).finally(release);
    expect(other.assigned).toHaveLength(1);
    await first;
  });
});
