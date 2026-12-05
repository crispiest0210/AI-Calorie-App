import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { withService, withUser } from '../src/db';
import { pull, push } from '../src/routes/sync';
import { startHarness, USER_A, type Harness } from './harness';

const waterRow = (n: number) => ({
  table: 'water_entry' as const,
  row: {
    id: `44444444-4444-4444-8444-${String(n).padStart(12, '0')}`,
    updatedAt: 1_789_000_000_000 + n,
    deletedAt: null,
    localDate: '2026-09-20',
    loggedAt: 1_789_000_000_000 + n,
    amountMl: 250,
  },
});

describe('sync pull paging', () => {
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

  it('pages in revision order, flags hasMore, and ends on an empty page at the same cursor', async () => {
    await withUser(h.pool, USER_A, (sql) => push(sql, USER_A, { changes: [1, 2, 3].map(waterRow) }));

    const first = await withUser(h.pool, USER_A, (sql) => pull(sql, USER_A, 0, 2));
    expect(first.changes).toHaveLength(2);
    expect(first.hasMore).toBe(true);

    const second = await withUser(h.pool, USER_A, (sql) => pull(sql, USER_A, first.nextCursor, 2));
    expect(second.changes).toHaveLength(1);
    expect(second.hasMore).toBe(false);
    expect(second.changes[0]!.serverRev).toBeGreaterThan(first.nextCursor);

    const done = await withUser(h.pool, USER_A, (sql) => pull(sql, USER_A, second.nextCursor, 2));
    expect(done).toEqual({ changes: [], nextCursor: second.nextCursor, hasMore: false });
  });

  it('refuses a cursor older than the purge watermark, but always lets a full re-pull from zero through', async () => {
    await withUser(h.pool, USER_A, (sql) => push(sql, USER_A, { changes: [waterRow(1)] }));
    await withService(h.pool, (sql) =>
      sql.query('insert into sync_watermark (user_id, purged_below_rev) values ($1, 1000000)', [USER_A]),
    );

    await expect(withUser(h.pool, USER_A, (sql) => pull(sql, USER_A, 5))).rejects.toMatchObject({
      code: 'sync_cursor_expired',
    });
    const full = await withUser(h.pool, USER_A, (sql) => pull(sql, USER_A, 0));
    expect(full.changes).toHaveLength(1);
  });
});
