import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '../src/errors';
import { withService, withUser } from '../src/db';
import { push } from '../src/routes/sync';
import { startHarness, USER_A, type Harness } from './harness';

const FOOD_ID = '66666666-6666-4666-8666-000000000001';

const customFood = {
  table: 'food' as const,
  row: {
    id: FOOD_ID,
    updatedAt: 1_789_000_000_000,
    deletedAt: null,
    kind: 'custom' as const,
    name: 'My granola',
    brand: null,
    gtin: null,
    sourceRef: 'user',
    qualityTier: 'user' as const,
    densityGPerMl: null,
    nutrients: [],
    portions: [],
    recipe: null,
  },
};

describe('sync push of a custom food without a user source_release', () => {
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

  it('fails with server_error and stores nothing', async () => {
    await withService(h.pool, (sql) => sql.query(`update source_release set provider = 'fdc' where provider = 'user'`));
    try {
      const failure = await withUser(h.pool, USER_A, (sql) => push(sql, USER_A, { changes: [customFood] })).then(
        () => null,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(ApiError);
      expect((failure as ApiError).code).toBe('server_error');
    } finally {
      await withService(h.pool, (sql) => sql.query(`update source_release set provider = 'user' where id = $1`, [h.userReleaseId]));
    }
    const { rows } = await withService(h.pool, (sql) => sql.query(`select id from food where id = $1`, [FOOD_ID]));
    expect(rows).toHaveLength(0);
  });
});
