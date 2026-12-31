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

describe('sync push limits and upserts', () => {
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

  it('refuses a batch above the row cap before writing anything', async () => {
    const changes = Array.from({ length: 501 }, (_, n) => waterRow(n + 1));
    await expect(withUser(h.pool, USER_A, (sql) => push(sql, USER_A, { changes }))).rejects.toMatchObject({
      code: 'validation_failed',
    });
    const page = await withUser(h.pool, USER_A, (sql) => pull(sql, USER_A, 0));
    expect(page.changes).toEqual([]);
  });

  it('re-pushing a water preset updates it in place and gives it a newer revision', async () => {
    const row = (label: string, updatedAt: number) => ({
      table: 'water_preset' as const,
      row: {
        id: '44444444-4444-4444-8444-0000000000aa',
        updatedAt,
        deletedAt: null,
        label,
        amountMl: 330,
        position: 0,
      },
    });
    const first = await withUser(h.pool, USER_A, (sql) => push(sql, USER_A, { changes: [row('Glass', 1_789_000_000_001)] }));
    const second = await withUser(h.pool, USER_A, (sql) => push(sql, USER_A, { changes: [row('Bottle', 1_789_000_000_002)] }));
    expect(second.assigned[0]!.serverRev).toBeGreaterThan(first.assigned[0]!.serverRev);
    const page = await withUser(h.pool, USER_A, (sql) => pull(sql, USER_A, 0));
    const presets = page.changes.filter((c) => c.table === 'water_preset');
    expect(presets).toHaveLength(1);
    expect(presets[0]!.row).toMatchObject({ label: 'Bottle', amountMl: 330 });
  });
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

  it('returns a null preset label and a deletion time as stored', async () => {
    const preset = {
      table: 'water_preset' as const,
      row: { id: '44444444-4444-4444-8444-0000000000bb', updatedAt: 1_789_000_000_010, deletedAt: null, label: null, amountMl: 200, position: 1 },
    };
    const gone = { ...waterRow(7), row: { ...waterRow(7).row, deletedAt: 1_789_000_000_020, updatedAt: 1_789_000_000_020 } };
    await withUser(h.pool, USER_A, (sql) => push(sql, USER_A, { changes: [preset, gone] }));
    const page = await withUser(h.pool, USER_A, (sql) => pull(sql, USER_A, 0));
    expect(page.changes.find((c) => c.table === 'water_preset')!.row).toMatchObject({ label: null, deletedAt: null, amountMl: 200 });
    expect(page.changes.find((c) => c.table === 'water_entry')!.row).toMatchObject({ deletedAt: 1_789_000_000_020 });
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

  it('returns a custom food with its density, portions and recipe totals as stored', async () => {
    const food = {
      table: 'food' as const,
      row: {
        id: '44444444-4444-4444-8444-0000000000f1',
        updatedAt: 1_789_000_000_030,
        deletedAt: null,
        kind: 'custom' as const,
        name: 'Broth',
        brand: null,
        gtin: null,
        sourceRef: 'user',
        qualityTier: 'user' as const,
        densityGPerMl: '1.05',
        nutrients: [{ nutrientCode: 'energy_kcal' as const, amountPer100g: '12.5', derivation: 'reported' as const }],
        portions: [{ id: '44444444-4444-4444-8444-0000000000f2', label: 'cup', gramWeight: '250', source: 'user' as const, position: 0 }],
        recipe: { servings: '2', totalCookedGrams: '500', ingredients: [] },
      },
    };
    await withUser(h.pool, USER_A, (sql) => push(sql, USER_A, { changes: [food] }));
    const page = await withUser(h.pool, USER_A, (sql) => pull(sql, USER_A, 0));
    expect(page.changes).toHaveLength(1);
    expect(page.changes[0]!.row).toMatchObject({
      name: 'Broth',
      densityGPerMl: '1.05',
      nutrients: [{ nutrientCode: 'energy_kcal', amountPer100g: '12.5' }],
      portions: [{ label: 'cup', gramWeight: '250', position: 0 }],
      recipe: { servings: '2', totalCookedGrams: '500', ingredients: [] },
    });
  });
});
