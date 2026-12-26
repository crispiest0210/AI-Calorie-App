import { describe, expect, it, vi } from 'vitest';
import { normalizeGtin } from '@nt/core';
import { MAX_SEARCH_LENGTH, MAX_SEARCH_LIMIT, MIN_SEARCH_LENGTH, detail, escapeLike, lookupBarcode, search } from '../src/routes/foods';
import type { Sql } from '../src/db';

describe('normalizeGtin', () => {
  it('pads UPC-A and EAN-13 to 14 digits so they compare equal', () => {
    expect(normalizeGtin('049000028911')).toBe('00049000028911');
    expect(normalizeGtin('0049000028911')).toBe('00049000028911');
  });

  it('ignores spaces and hyphens in a scanned code', () => {
    expect(normalizeGtin('0 49000-02891 1')).toBe('00049000028911');
  });

  it('keeps an already-14-digit code unchanged', () => {
    expect(normalizeGtin('10049000028918')).toBe('10049000028918');
  });

  it('rejects empty, non-numeric and over-long input', () => {
    expect(normalizeGtin('')).toBeNull();
    expect(normalizeGtin('abc')).toBeNull();
    expect(normalizeGtin('123456789012345')).toBeNull();
  });
});

describe('search limits', () => {
  function recorder() {
    const calls: unknown[][] = [];
    const sql = {
      query: async (_text: string, params: unknown[]) => {
        calls.push(params);
        return { rows: [] };
      },
    } as unknown as Sql;
    return { sql, calls };
  }

  it('does not query for a needle shorter than the minimum', async () => {
    const { sql, calls } = recorder();
    expect(await search(sql, 'a'.repeat(MIN_SEARCH_LENGTH - 1))).toEqual([]);
    expect(await search(sql, '   ')).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('trims and lowercases the query and builds the prefix pattern', async () => {
    const { sql, calls } = recorder();
    await search(sql, '  Rice ');
    expect(calls[0]).toEqual(['rice', 'rice%', MAX_SEARCH_LIMIT]);
  });

  it('cuts an over-long query to the maximum length before it reaches the database', async () => {
    const { sql, calls } = recorder();
    await search(sql, 'a'.repeat(MAX_SEARCH_LENGTH + 500));
    expect(calls[0]?.[0]).toBe('a'.repeat(MAX_SEARCH_LENGTH));
    await search(sql, `${'a'.repeat(MAX_SEARCH_LENGTH - 1)} b`);
    expect(calls[1]?.[0]).toBe('a'.repeat(MAX_SEARCH_LENGTH - 1));
  });

  it('escapes LIKE wildcards in the prefix pattern but not in the raw needle', async () => {
    const { sql, calls } = recorder();
    await search(sql, '50%_x\\y');
    expect(calls[0]?.slice(0, 2)).toEqual(['50%_x\\y', '50\\%\\_x\\\\y%']);
    expect(escapeLike('plain')).toBe('plain');
  });

  it('clamps the limit between 1 and the maximum', async () => {
    const { sql, calls } = recorder();
    await search(sql, 'rice', 1000);
    await search(sql, 'rice', 0);
    await search(sql, 'rice', 7);
    expect(calls.map((c) => c[2])).toEqual([MAX_SEARCH_LIMIT, 1, 7]);
  });
});

describe('detail citation URL', () => {
  /** Answers the food lookup with one row and the nutrient and portion lookups with none. */
  function foodWith(provider: string, sourceRef: string | null) {
    const food = {
      id: 'f1', name: 'Rice', brand: null, kind: 'food', quality_tier: 'lab', gtin: null,
      density_g_per_ml: null, source_ref: sourceRef, provider, dataset: 'ds', version: '1',
    };
    return {
      query: async (text: string) => ({ rows: text.includes('from food f join') ? [food] : [] }),
    } as unknown as Sql;
  }

  it('links Open Food Facts products to their product page', async () => {
    const { source } = await detail(foodWith('off', '3017620422003'), 'f1');
    expect(source.citationUrl).toBe('https://world.openfoodfacts.org/product/3017620422003');
  });

  it('has no citation for a provider without a link template or a food without a source ref', async () => {
    expect((await detail(foodWith('user', 'x'), 'f1')).source.citationUrl).toBeNull();
    expect((await detail(foodWith('fdc', null), 'f1')).source.citationUrl).toBeNull();
  });
});

describe('detail density', () => {
  function foodWithDensity(density: number | null) {
    const food = {
      id: 'f1', name: 'Milk', brand: null, kind: 'food', quality_tier: 'lab', gtin: null,
      density_g_per_ml: density, source_ref: null, provider: 'fdc', dataset: 'ds', version: '1',
    };
    return {
      query: async (text: string) => ({ rows: text.includes('from food f join') ? [food] : [] }),
    } as unknown as Sql;
  }

  it('returns the density as a string, and null when the food has none', async () => {
    expect((await detail(foodWithDensity(1.03), 'f1')).densityGPerMl).toBe('1.03');
    expect((await detail(foodWithDensity(null), 'f1')).densityGPerMl).toBeNull();
  });
});

describe('lookupBarcode', () => {
  it('remembers an upstream miss and returns null', async () => {
    const statements: string[] = [];
    const sql = {
      query: async (text: string) => {
        statements.push(text);
        return { rows: [] };
      },
    } as unknown as Sql;
    const fetchUpstream = vi.fn(async () => null);
    expect(await lookupBarcode(sql, '3017620422003', { fetchUpstream })).toBeNull();
    expect(fetchUpstream).toHaveBeenCalledWith('03017620422003');
    expect(statements.at(-1)).toContain('not_found');
  });

  it('answers a cached miss without asking upstream again', async () => {
    const sql = { query: async () => ({ rows: [{ food_id: null, not_found: true, fresh: true }] }) } as unknown as Sql;
    const fetchUpstream = vi.fn(async () => null);
    expect(await lookupBarcode(sql, '3017620422003', { fetchUpstream })).toBeNull();
    expect(fetchUpstream).not.toHaveBeenCalled();
  });
});
