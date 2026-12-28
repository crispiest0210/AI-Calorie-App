import { eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { customFoodFromLabel, dayTotals, localDateOf, totalOf } from '@nt/core';
import { readDay } from '../src/day';
import { foodPortion, waterPreset } from '../src/schema';
import * as entries from '../src/repositories/entries';
import * as foods from '../src/repositories/foods';
import * as goalsRepo from '../src/repositories/goals';
import * as outbox from '../src/repositories/outbox';
import * as water from '../src/repositories/water';
import { insertFood } from '../src/repositories/foods';
import { RELEASE_ID, catalogFood, customFood, freshDb } from './helpers';

const RICE = { energy_kcal: '123', protein_g: '2.74', carb_g: '25.6', fat_g: '0.97', fiber_g: '1.6', sodium_mg: '4' };
const CHICKEN = { energy_kcal: '165', protein_g: '31', carb_g: '0', fat_g: '3.6', fiber_g: '0', sodium_mg: '74' };

function seeded() {
  const { db, sqlite } = freshDb();
  const rice = catalogFood(db, 'Rice, brown, long-grain, cooked', RICE);
  const chicken = catalogFood(db, 'Chicken, breast, roasted', CHICKEN);
  return { db, sqlite, rice, chicken };
}

const logRice = (db: ReturnType<typeof seeded>['db'], rice: string, grams: string, at?: Date, mealSlot: 'breakfast' | 'lunch' | 'dinner' | 'snack' = 'lunch') =>
  entries.logFood(db, {
    foodId: rice,
    foodName: 'Rice, brown, long-grain, cooked',
    sourceReleaseId: RELEASE_ID,
    mealSlot,
    amountValue: grams,
    amountUnit: 'g',
    grams,
    gramsProvenance: 'user',
    nutrientsPer100g: RICE,
    ...(at ? { at } : {}),
  });

describe('food search', () => {
  it('finds foods by prefix as the user types', () => {
    const { db } = seeded();
    expect(foods.searchFoods(db, 'ric').map((f) => f.name)).toContain('Rice, brown, long-grain, cooked');
    expect(foods.searchFoods(db, 'chick bre').map((f) => f.name)).toEqual(['Chicken, breast, roasted']);
    expect(foods.searchFoods(db, 'zzz')).toEqual([]);
    expect(foods.searchFoods(db, '   ')).toEqual([]);
  });

  it('survives text that would otherwise be FTS syntax', () => {
    const { db } = seeded();
    expect(() => foods.searchFoods(db, 'rice OR "')).not.toThrow();
    expect(() => foods.searchFoods(db, 'rice NEAR/2 (')).not.toThrow();
    expect(foods.toFtsQuery('rice cooked')).toBe('"rice"* AND "cooked"*');
    expect(foods.toFtsQuery('  ')).toBeNull();
  });

  it('puts the user’s own foods first', () => {
    const { db } = seeded();
    customFood(db, 'Rice pudding, mine', { energy_kcal: '130' });
    expect(foods.searchFoods(db, 'rice')[0]!.kind).toBe('custom');
  });

  it('collapses the same food appearing in two USDA datasets, keeping the better tier', () => {
    const { db } = freshDb();
    catalogFood(db, 'Rice noodles, cooked', { energy_kcal: '107' }, { qualityTier: 'survey', sourceRef: 'fndds' });
    catalogFood(db, 'Rice noodles, cooked', { energy_kcal: '108' }, { qualityTier: 'lab', sourceRef: 'sr' });
    const results = foods.searchFoods(db, 'rice');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ qualityTier: 'lab', energyPer100g: '108' });
  });

  it('never collapses a custom food into a catalog food of the same name', () => {
    const { db } = freshDb();
    catalogFood(db, 'Granola', { energy_kcal: '450' });
    customFood(db, 'Granola', { energy_kcal: '480' });
    const results = foods.searchFoods(db, 'granola');
    expect(results).toHaveLength(2);
    expect(results[0]!.kind).toBe('custom');
  });

  it('ranks the plain food above one that merely starts with the same word', () => {
    const { db } = freshDb();
    catalogFood(db, 'Rice noodles, cooked', { energy_kcal: '108' });
    catalogFood(db, 'Rice, cooked, NFS', { energy_kcal: '129' }, { qualityTier: 'survey' });
    catalogFood(db, 'Rice, white, cooked, glutinous', { energy_kcal: '96' }, { qualityTier: 'survey' });
    const names = foods.searchFoods(db, 'rice').map((f) => f.name);
    expect(names[0]).toBe('Rice, cooked, NFS');
    expect(names.indexOf('Rice noodles, cooked')).toBeGreaterThan(names.indexOf('Rice, white, cooked, glutinous'));
  });

  it('prefers the shorter name when nothing else separates two foods', () => {
    const { db } = freshDb();
    catalogFood(db, 'Oats, whole grain, rolled, old fashioned', { energy_kcal: '379' });
    catalogFood(db, 'Oats, raw', { energy_kcal: '389' });
    expect(foods.searchFoods(db, 'oats')[0]!.name).toBe('Oats, raw');
  });

  it('carries energy per 100 g into the result row', () => {
    const { db, rice } = seeded();
    expect(foods.searchFoods(db, 'rice').find((f) => f.id === rice)!.energyPer100g).toBe('123');
  });

  it('hides deleted foods', () => {
    const { db, rice } = seeded();
    foods.softDeleteFood(db, rice);
    expect(foods.searchFoods(db, 'rice')).toEqual([]);
    expect(foods.foodDetail(db, rice)).toBeNull();
  });

  it('creates a custom food with its portion and queues exactly one upsert', () => {
    const { db } = freshDb();
    const { food } = customFoodFromLabel({
      name: 'Protein bar',
      basis: 'per_serving',
      servingGrams: 50,
      servingLabel: '1 bar',
      values: { energy_kcal: '200' },
    });
    const id = foods.createCustomFood(db, food, { sourceReleaseId: RELEASE_ID, ownerUserId: 'user-1' });
    const detail = foods.foodDetail(db, id)!;
    expect(detail.name).toBe('Protein bar');
    expect(detail.portions.map((p) => p.label)).toEqual(['1 bar']);
    expect(outbox.pending(db).map((o) => [o.tableName, o.rowId, o.op])).toEqual([['food', id, 'upsert']]);
  });
});

describe('meal browsing', () => {
  function withCategories() {
    const { db } = freshDb();
    for (let i = 0; i < 4; i += 1) {
      catalogFood(db, `Hamburger variant ${i}`, { energy_kcal: '250' }, { category: 'Burgers' });
    }
    catalogFood(db, 'Hamburger, NFS', { energy_kcal: '254' }, { category: 'Burgers' });
    for (let i = 0; i < 3; i += 1) {
      catalogFood(db, `Coffee variant ${i}`, { energy_kcal: '2' }, { category: 'Coffee' });
    }
    catalogFood(db, 'Lonely food', { energy_kcal: '100' }, { category: 'Obscure things' });
    catalogFood(db, 'Uncategorised', { energy_kcal: '100' });
    return db;
  }

  it('lists categories with featured ones first', () => {
    const db = withCategories();
    const categories = foods.mealCategories(db);
    expect(categories[0]).toMatchObject({ category: 'Burgers', count: 5, featured: true });
    expect(categories[1]).toMatchObject({ category: 'Coffee', count: 3, featured: true });
  });

  it('leaves out categories too thin to browse, and foods with none', () => {
    const db = withCategories();
    const names = foods.mealCategories(db).map((c) => c.category);
    expect(names).not.toContain('Obscure things');
    expect(names.every((n) => n !== null)).toBe(true);
  });

  it('lists a category’s foods, plainest first', () => {
    const db = withCategories();
    const names = foods.foodsInCategory(db, 'Burgers').map((f) => f.name);
    expect(names[0]).toBe('Hamburger, NFS');
    expect(names).toHaveLength(5);
    expect(foods.foodsInCategory(db, 'Nothing here')).toEqual([]);
  });

  it('counts and lists only live foods, ranks the rest by size and honours the limits', () => {
    const db = withCategories();
    for (let i = 0; i < 4; i += 1) catalogFood(db, `Sauce variant ${i}`, { energy_kcal: '50' }, { category: 'Sauces' });
    for (let i = 0; i < 3; i += 1) catalogFood(db, `Salad variant ${i}`, { energy_kcal: '40' }, { category: 'Salads' });
    const gone = catalogFood(db, 'Sauce variant gone', { energy_kcal: '50' }, { category: 'Sauces' });
    const thin = catalogFood(db, 'Salad variant gone', { energy_kcal: '40' }, { category: 'Salads' });
    db.run(sql`update food set deleted_at = 1 where id in (${gone}, ${thin})`);

    const rest = foods.mealCategories(db).filter((c) => !c.featured);
    expect(rest).toEqual([
      { category: 'Sauces', count: 4, featured: false },
      { category: 'Salads', count: 3, featured: false },
    ]);
    expect(foods.mealCategories(db, 3).map((c) => c.category)).toEqual(['Burgers', 'Coffee', 'Sauces']);
    expect(foods.foodsInCategory(db, 'Sauces').map((f) => f.name)).not.toContain('Sauce variant gone');
    expect(foods.foodsInCategory(db, 'Burgers', 2)).toHaveLength(2);
  });
});

describe('food detail', () => {
  it('returns nutrients and portions together', () => {
    const { db } = freshDb();
    const { food } = customFoodFromLabel({ name: 'Protein bar', basis: 'per_serving', servingGrams: 50, servingLabel: '1 bar', values: { energy_kcal: '200', protein_g: '20' } });
    const id = db.transaction((tx) => insertFood(tx, food, { sourceReleaseId: RELEASE_ID }));
    const detail = foods.foodDetail(db, id)!;
    expect(detail.nutrientsPer100g).toEqual({ energy_kcal: '400', protein_g: '40' });
    expect(detail.portions).toEqual([{ id: expect.any(String), label: '1 bar', gramWeight: '50', source: 'user' }]);
    expect(detail.qualityTier).toBe('user');
  });

  it('uses the ids and sync flag the caller supplies', () => {
    const { db } = freshDb();
    const { food } = customFoodFromLabel({ name: 'Protein bar', basis: 'per_serving', servingGrams: 50, servingLabel: '1 bar', values: { energy_kcal: '200' } });
    const id = db.transaction((tx) =>
      insertFood(tx, food, { sourceReleaseId: RELEASE_ID, id: 'food-fixed', synced: false, now: 1_000, portionId: (i) => `portion-${i}` }),
    );
    expect(id).toBe('food-fixed');
    expect(foods.foodDetail(db, id)!.portions).toEqual([{ id: 'portion-0', label: '1 bar', gramWeight: '50', source: 'user' }]);
  });

  it('syncs custom foods by default but not catalog kinds', () => {
    const { db } = freshDb();
    const { food } = customFoodFromLabel({ name: 'Protein bar', basis: 'per_serving', servingGrams: 50, servingLabel: '1 bar', values: { energy_kcal: '200' } });
    expect(outbox.pendingCount(db)).toBe(0);
    const custom = db.transaction((tx) => insertFood(tx, food, { sourceReleaseId: RELEASE_ID }));
    expect(outbox.pending(db).map((o) => o.rowId)).toEqual([custom]);
    expect(foods.foodDetail(db, custom)).not.toBeNull();
    const generic = db.transaction((tx) => insertFood(tx, { ...food, kind: 'generic' }, { sourceReleaseId: RELEASE_ID }));
    expect(outbox.pendingCount(db)).toBe(1);
    expect(outbox.pending(db).map((o) => o.rowId)).not.toContain(generic);
  });

  it('drops a portion whose stored gram weight is unreadable and warns without the value', () => {
    const { db, sqlite } = freshDb();
    const { food } = customFoodFromLabel({ name: 'Protein bar', basis: 'per_serving', servingGrams: 50, servingLabel: '1 bar', values: { energy_kcal: '200' } });
    const id = db.transaction((tx) => insertFood(tx, food, { sourceReleaseId: RELEASE_ID }));
    sqlite.prepare("update food_portion set gram_weight = 'lots' where food_id = ?").run(id);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(foods.foodDetail(db, id)!.portions).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('food_portion.gram_weight');
    expect(String(warn.mock.calls[0]![0])).not.toContain('lots');
    warn.mockRestore();
  });

  it('records a custom food in the outbox but never a catalog food', () => {
    const { db } = freshDb();
    catalogFood(db, 'Rice', RICE);
    expect(outbox.pendingCount(db)).toBe(0);
    customFood(db, 'My granola', { energy_kcal: '450' });
    expect(outbox.pending(db).map((r) => [r.tableName, r.op])).toEqual([['food', 'upsert']]);
  });
});

describe('food deletion and last amounts', () => {
  it('queues a delete in the outbox when a custom food is soft-deleted', () => {
    const { db } = freshDb();
    const id = customFood(db, 'My granola', { energy_kcal: '450' });
    foods.softDeleteFood(db, id);
    expect(outbox.pending(db).map((r) => [r.tableName, r.op])).toEqual([['food', 'upsert'], ['food', 'delete']]);
  });

  it('reports the amount of the latest live entry, ignoring deleted ones', () => {
    const { db, rice } = seeded();
    logRice(db, rice, '100', new Date(2026, 0, 1, 8));
    logRice(db, rice, '150', new Date(2026, 0, 1, 12));
    const latest = logRice(db, rice, '200', new Date(2026, 0, 1, 18));
    expect(foods.lastAmountFor(db, rice)).toMatchObject({ amountValue: '200', grams: '200' });
    entries.deleteEntry(db, latest);
    expect(foods.lastAmountFor(db, rice)).toMatchObject({ amountValue: '150', grams: '150' });
  });
});

describe('recent and frequent foods', () => {
  const logChicken = (db: ReturnType<typeof seeded>['db'], chicken: string, at: Date) =>
    entries.logFood(db, {
      foodId: chicken,
      foodName: 'Chicken, breast, roasted',
      sourceReleaseId: RELEASE_ID,
      mealSlot: 'dinner',
      amountValue: '100',
      amountUnit: 'g',
      grams: '100',
      gramsProvenance: 'user',
      nutrientsPer100g: CHICKEN,
      at,
    });

  it('lists each food once, most recently logged first, ignoring deleted entries and foods', () => {
    const { db, rice, chicken } = seeded();
    logRice(db, rice, '100', new Date(2026, 0, 1, 8));
    logChicken(db, chicken, new Date(2026, 0, 1, 12));
    const latestRice = logRice(db, rice, '100', new Date(2026, 0, 1, 18));
    expect(foods.recentFoods(db).map((f) => f.id)).toEqual([rice, chicken]);
    entries.deleteEntry(db, latestRice);
    expect(foods.recentFoods(db).map((f) => f.id)).toEqual([chicken, rice]);
    foods.softDeleteFood(db, chicken);
    expect(foods.recentFoods(db).map((f) => f.id)).toEqual([rice]);
    expect(foods.recentFoods(db, 0)).toEqual([]);
  });

  it('ranks by uses inside the window, breaking ties by name, and honours the limit', () => {
    const { db, rice, chicken } = seeded();
    logRice(db, rice, '100', new Date(2026, 0, 1, 8));
    logRice(db, rice, '100', new Date(2026, 0, 2, 8));
    logChicken(db, chicken, new Date(2026, 0, 2, 12));
    logChicken(db, chicken, new Date(2026, 0, 3, 12));
    expect(foods.frequentFoods(db, 0).map((f) => f.id)).toEqual([chicken, rice]);
    // Later window: the early rice is out, the two chicken entries stay.
    expect(foods.frequentFoods(db, new Date(2026, 0, 2, 9).getTime()).map((f) => f.id)).toEqual([chicken]);
    expect(foods.frequentFoods(db, new Date(2026, 0, 2, 0).getTime()).map((f) => f.id)).toEqual([chicken, rice]);
    expect(foods.frequentFoods(db, 0, 1).map((f) => f.id)).toEqual([chicken]);
    expect(foods.frequentFoods(db, new Date(2027, 0, 1).getTime())).toEqual([]);
  });
});

describe('source releases', () => {
  it('finds the active release per provider and null when a provider has none', () => {
    const { db, sqlite } = freshDb();
    expect(foods.activeSourceRelease(db)).toBe(RELEASE_ID);
    expect(foods.activeSourceRelease(db, 'user')).toBeNull();
    sqlite.prepare("insert into source_release (id, provider, imported_at, is_active) values ('user-1', 'user', 0, 1), ('user-0', 'user', 0, 0)").run();
    expect(foods.activeSourceRelease(db, 'user')).toBe('user-1');
    sqlite.prepare("update source_release set is_active = 0 where id = ?").run(RELEASE_ID);
    expect(foods.activeSourceRelease(db)).toBeNull();
  });

  it('reads a release for the provenance sheet and null for an unknown id', () => {
    const { db } = freshDb();
    expect(foods.sourceRelease(db, RELEASE_ID)).toEqual({ id: RELEASE_ID, provider: 'fdc', dataset: 'sr_legacy', version: 'test', releasedOn: '2026-01-01' });
    expect(foods.sourceRelease(db, 'nope')).toBeNull();
  });
});

describe('logging', () => {
  it('writes an entry and its outbox record in one transaction', () => {
    const { db, rice } = seeded();
    const id = logRice(db, rice, '150');
    expect(entries.entriesForDate(db, localDateOf()).map((e) => e.id)).toEqual([id]);
    expect(outbox.pending(db).map((r) => r.rowId)).toEqual([id]);
  });

  it('computes the day total from the snapshot, not the catalog', () => {
    const { db, rice } = seeded();
    logRice(db, rice, '150');
    const day = readDay(db, localDateOf());
    expect(totalOf(day.totals.total, 'energy_kcal')).toBe('184.5');
    expect(day.totals.byMeal.lunch.values.protein_g).toBe('4.11');
  });

  it('keeps a past day fixed when the catalog food changes', () => {
    const { db, sqlite, rice } = seeded();
    logRice(db, rice, '100');
    sqlite.prepare("update food_nutrient set amount_per_100g = '999' where food_id = ? and nutrient_code = 'energy_kcal'").run(rice);
    const day = readDay(db, localDateOf());
    expect(totalOf(day.totals.total, 'energy_kcal')).toBe('123');
  });

  it('logs a quick add with absolute numbers', () => {
    const { db } = freshDb();
    entries.logQuickAdd(db, { mealSlot: 'snack', nutrients: { energy_kcal: '250' }, label: 'Cafeteria lunch' });
    const day = readDay(db, localDateOf());
    expect(day.entries[0]).toMatchObject({ entryKind: 'quick_add', foodName: 'Cafeteria lunch', amountUnit: 'kcal' });
    expect(totalOf(day.totals.total, 'energy_kcal')).toBe('250');
    expect(totalOf(day.totals.total, 'protein_g')).toBeNull();
  });

  it('rejects quick-add nutrients the sync contract would refuse, without queueing anything', () => {
    const { db } = freshDb();
    for (const bad of ['', '1e3', '12.', 'abc']) {
      expect(() => entries.logQuickAdd(db, { mealSlot: 'snack', nutrients: { energy_kcal: bad } })).toThrow();
    }
    expect(entries.entriesForDate(db, localDateOf())).toHaveLength(0);
    expect(outbox.pending(db)).toHaveLength(0);
  });

  it('rejects food entries with a non-positive amount or malformed nutrients, without queueing anything', () => {
    const { db, rice } = seeded();
    for (const bad of ['0', '-5', 'abc', '']) {
      expect(() => logRice(db, rice, bad)).toThrow(RangeError);
    }
    expect(() =>
      entries.logFood(db, {
        foodId: rice, foodName: 'Rice', sourceReleaseId: RELEASE_ID, mealSlot: 'lunch', amountValue: '100',
        amountUnit: 'g', grams: '100', gramsProvenance: 'user', nutrientsPer100g: { energy_kcal: '1e3' },
      }),
    ).toThrow();
    const id = logRice(db, rice, '100');
    const queued = outbox.pending(db).length;
    expect(() => entries.updateEntry(db, id, { grams: '-1' })).toThrow(RangeError);
    expect(() => entries.updateEntry(db, id, { amountValue: '0' })).toThrow(RangeError);
    expect(outbox.pending(db)).toHaveLength(queued);
    expect(entries.entriesForDate(db, localDateOf())).toHaveLength(1);
  });

  it('refuses to log a food that is not in the catalog, without writing or queueing anything', () => {
    const { db } = seeded();
    expect(() => logRice(db, 'no-such-food', '100')).toThrow();
    expect(entries.entriesForDate(db, localDateOf())).toHaveLength(0);
    expect(outbox.pending(db)).toHaveLength(0);
  });

  it('rejects a blank food name and trims the stored snapshot, without queueing anything on rejection', () => {
    const { db, rice } = seeded();
    const base = {
      foodId: rice, sourceReleaseId: RELEASE_ID, mealSlot: 'lunch' as const, amountValue: '100',
      amountUnit: 'g' as const, grams: '100', gramsProvenance: 'user' as const, nutrientsPer100g: { energy_kcal: '130' },
    };
    expect(() => entries.logFood(db, { ...base, foodName: '   ' })).toThrow(RangeError);
    expect(outbox.pending(db)).toHaveLength(0);
    entries.logFood(db, { ...base, foodName: '  Rice  ' });
    expect(entries.entriesForDate(db, localDateOf())[0]!.foodName).toBe('Rice');
  });

  it('names an unlabelled quick add', () => {
    const { db } = freshDb();
    entries.logQuickAdd(db, { mealSlot: 'snack', nutrients: { energy_kcal: '100' }, label: '  ' });
    expect(entries.entriesForDate(db, localDateOf())[0]!.foodName).toBe('Quick add');
  });

  it('edits an entry and re-queues it', () => {
    const { db, rice } = seeded();
    const id = logRice(db, rice, '150');
    entries.updateEntry(db, id, { grams: '200', amountValue: '200', mealSlot: 'dinner', note: 'second helping' });
    const entry = entries.entryById(db, id)!;
    expect(entry).toMatchObject({ grams: '200', mealSlot: 'dinner', note: 'second helping' });
    expect(outbox.pending(db)).toHaveLength(2);
  });

  it('edits a quick add to zero energy and keeps its grams null', () => {
    const { db } = seeded();
    entries.logQuickAdd(db, { mealSlot: 'snack', nutrients: { energy_kcal: '100' } });
    const quick = entries.entriesForDate(db, localDateOf()).find((e) => e.entryKind === 'quick_add')!;
    entries.updateEntry(db, quick.id, { amountValue: '0', grams: null });
    expect(entries.entryById(db, quick.id)).toMatchObject({ amountValue: '0', grams: null });
  });

  it('reads the release an entry was logged from, and none for a quick add or an unknown id', () => {
    const { db, rice } = seeded();
    const id = logRice(db, rice, '150');
    const quick = entries.logQuickAdd(db, { mealSlot: 'snack', nutrients: { energy_kcal: '100' } });
    expect(entries.entrySourceReleaseId(db, id)).toBe(RELEASE_ID);
    expect(entries.entrySourceReleaseId(db, quick)).toBeNull();
    expect(entries.entrySourceReleaseId(db, 'missing')).toBeNull();
  });

  it('names a quick add by its trimmed label, or "Quick add" when the label is blank, and defaults energy to zero', () => {
    const { db } = freshDb();
    const labelled = entries.logQuickAdd(db, { mealSlot: 'snack', label: '  Coffee  ', nutrients: { energy_kcal: '5' } });
    const blank = entries.logQuickAdd(db, { mealSlot: 'snack', label: '   ', nutrients: { protein_g: '3' } });
    expect(entries.entryById(db, labelled)).toMatchObject({ foodName: 'Coffee', amountValue: '5' });
    expect(entries.entryById(db, blank)).toMatchObject({ foodName: 'Quick add', amountValue: '0' });
    expect(entries.entryById(db, 'missing')).toBeNull();
  });

  it('rejects edited quick-add nutrients the sync contract would refuse, without queueing anything', () => {
    const { db } = freshDb();
    const id = entries.logQuickAdd(db, { mealSlot: 'snack', nutrients: { energy_kcal: '100' } });
    const queued = outbox.pending(db).length;
    expect(() => entries.updateEntry(db, id, { nutrientsAbsolute: { energy_kcal: '1e3' } })).toThrow();
    expect(entries.entryById(db, id)!.nutrientsAbsolute).toEqual({ energy_kcal: '100' });
    expect(outbox.pending(db)).toHaveLength(queued);
  });

  it('falls back to the grams, or to zero, when a stored amount is unreadable, and warns without the value', () => {
    const { db, sqlite, rice } = seeded();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const id = logRice(db, rice, '150');
    sqlite.prepare("update log_entry set amount_value = 'lots', amount_unit = 'ml' where id = ?").run(id);
    expect(entries.entryById(db, id)).toMatchObject({ amountValue: '150', amountUnit: 'g' });
    const quick = entries.logQuickAdd(db, { mealSlot: 'lunch', label: 'Cafeteria lunch', nutrients: { energy_kcal: '600' } });
    sqlite.prepare("update log_entry set amount_value = 'lots' where id = ?").run(quick);
    expect(entries.entryById(db, quick)).toMatchObject({ amountValue: '0', amountUnit: 'kcal' });
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]![0])).toContain('log_entry.amount_value');
    expect(String(warn.mock.calls[0]![0])).not.toContain('lots');
    warn.mockRestore();
  });

  it('leaves untouched fields alone on a partial edit', () => {
    const { db, rice } = seeded();
    const id = logRice(db, rice, '150');
    entries.updateEntry(db, id, { note: 'x' });
    expect(entries.entryById(db, id)).toMatchObject({ grams: '150', mealSlot: 'lunch', amountUnit: 'g' });
  });

  it('edits the portion of an entry and re-queues it', () => {
    const { db, rice } = seeded();
    const id = logRice(db, rice, '150');
    const queued = outbox.pendingCount(db);
    db.insert(foodPortion).values({ id: 'portion-x', foodId: rice, label: '1 cup', gramWeight: '195', source: 'fdc' }).run();
    entries.updateEntry(db, id, { portionId: 'portion-x' });
    expect(entries.entryById(db, id)).toMatchObject({ portionId: 'portion-x' });
    expect(outbox.pendingCount(db)).toBeGreaterThan(queued);
  });

  it('edits the unit and provenance of an entry and re-queues it', () => {
    const { db, rice } = seeded();
    const id = logRice(db, rice, '150');
    const queued = outbox.pendingCount(db);
    entries.updateEntry(db, id, { amountUnit: 'ml', gramsProvenance: 'ai_estimate' });
    expect(entries.entryById(db, id)).toMatchObject({ amountUnit: 'ml', gramsProvenance: 'ai_estimate', grams: '150' });
    expect(outbox.pendingCount(db)).toBeGreaterThan(queued);
  });

  it('ignores deleting an unknown or already-deleted entry instead of queueing a tombstone', () => {
    const { db, rice } = seeded();
    const id = logRice(db, rice, '150');
    entries.deleteEntry(db, id);
    const queued = outbox.pendingCount(db);
    entries.deleteEntry(db, id);
    entries.deleteEntry(db, 'no-such-entry');
    expect(outbox.pendingCount(db)).toBe(queued);
  });

  it('ignores restoring a live or unknown entry instead of queueing an upsert', () => {
    const { db, rice } = seeded();
    const id = logRice(db, rice, '150');
    const queued = outbox.pendingCount(db);
    entries.restoreEntry(db, id);
    entries.restoreEntry(db, 'no-such-entry');
    expect(outbox.pendingCount(db)).toBe(queued);
  });

  it('ignores editing an unknown or deleted entry instead of queueing an upsert', () => {
    const { db, rice } = seeded();
    const id = logRice(db, rice, '150');
    entries.deleteEntry(db, id);
    const queued = outbox.pendingCount(db);
    entries.updateEntry(db, id, { note: 'x' });
    entries.updateEntry(db, 'no-such-entry', { note: 'x' });
    expect(outbox.pendingCount(db)).toBe(queued);
  });

  it('ignores deleting an unknown or already-deleted food instead of queueing a tombstone', () => {
    const { db, rice } = seeded();
    foods.softDeleteFood(db, rice);
    const queued = outbox.pendingCount(db);
    foods.softDeleteFood(db, rice);
    foods.softDeleteFood(db, 'no-such-food');
    expect(outbox.pendingCount(db)).toBe(queued);
  });

  it('soft-deletes with undo, leaving a tombstone for sync', () => {
    const { db, sqlite, rice } = seeded();
    const id = logRice(db, rice, '150');
    entries.deleteEntry(db, id);
    expect(entries.entriesForDate(db, localDateOf())).toEqual([]);
    expect(sqlite.prepare('select count(*) as n from log_entry').get()).toEqual({ n: 1 });
    expect(outbox.pending(db).at(-1)!.op).toBe('delete');

    entries.restoreEntry(db, id);
    expect(entries.entriesForDate(db, localDateOf())).toHaveLength(1);
  });

  it('copies a meal from another day, keeping each snapshot', () => {
    const { db, rice, chicken } = seeded();
    const yesterday = new Date(Date.now() - 86_400_000);
    logRice(db, rice, '150', yesterday, 'breakfast');
    entries.logFood(db, {
      foodId: chicken,
      foodName: 'Chicken, breast, roasted',
      sourceReleaseId: RELEASE_ID,
      mealSlot: 'breakfast',
      amountValue: '100',
      amountUnit: 'g',
      grams: '100',
      gramsProvenance: 'user',
      nutrientsPer100g: CHICKEN,
      at: yesterday,
    });

    const from = localDateOf(yesterday);
    const today = localDateOf();
    const copied = entries.copyMeal(db, { date: from, mealSlot: 'breakfast' }, { date: today, mealSlot: 'breakfast' });
    expect(copied).toHaveLength(2);
    const day = readDay(db, today);
    expect(day.entries.map((e) => e.foodName)).toEqual(['Rice, brown, long-grain, cooked', 'Chicken, breast, roasted']);
    expect(totalOf(day.totals.byMeal.breakfast, 'energy_kcal')).toBe('349.5');
  });

  it('skips deleted entries when copying a meal and queues one upsert per copy', () => {
    const { db, rice } = seeded();
    const yesterday = new Date(Date.now() - 86_400_000);
    logRice(db, rice, '150', yesterday, 'breakfast');
    const removed = logRice(db, rice, '90', new Date(yesterday.getTime() + 1000), 'breakfast');
    entries.deleteEntry(db, removed);
    const before = outbox.pendingCount(db);

    const copied = entries.copyMeal(db, { date: localDateOf(yesterday), mealSlot: 'breakfast' }, { date: localDateOf(), mealSlot: 'breakfast' });

    expect(copied).toHaveLength(1);
    expect(entries.entriesForDate(db, localDateOf()).map((e) => e.amountValue)).toEqual(['150']);
    expect(outbox.pending(db).slice(before).map((r) => [r.rowId, r.op])).toEqual([[copied[0], 'upsert']]);
  });

  it('copies nothing when the source meal is empty', () => {
    const { db } = freshDb();
    expect(entries.copyMeal(db, { date: '2026-01-01', mealSlot: 'lunch' }, { date: '2026-01-02', mealSlot: 'lunch' })).toEqual([]);
  });

  it('rejects a copy target date that is not a real calendar day, without writing anything', () => {
    const { db, rice } = seeded();
    const from = localDateOf(new Date(Date.now() - 86_400_000));
    logRice(db, rice, '150', new Date(Date.now() - 86_400_000));
    const before = outbox.pendingCount(db);
    for (const bad of ['', 'tomorrow', '2026-02-30']) {
      expect(() => entries.copyMeal(db, { date: from, mealSlot: 'breakfast' }, { date: bad as never, mealSlot: 'breakfast' })).toThrow(RangeError);
    }
    expect(outbox.pendingCount(db)).toBe(before);
  });

  it('lists recents and frequents for the Log sheet', () => {
    const { db, rice, chicken } = seeded();
    logRice(db, rice, '150', new Date(Date.now() - 3000));
    logRice(db, rice, '120', new Date(Date.now() - 2000));
    entries.logFood(db, {
      foodId: chicken,
      foodName: 'Chicken, breast, roasted',
      sourceReleaseId: RELEASE_ID,
      mealSlot: 'dinner',
      amountValue: '100',
      amountUnit: 'g',
      grams: '100',
      gramsProvenance: 'user',
      nutrientsPer100g: CHICKEN,
    });
    expect(foods.recentFoods(db).map((f) => f.id)).toEqual([chicken, rice]);
    expect(foods.frequentFoods(db, 0).map((f) => f.id)).toEqual([rice, chicken]);
    expect(foods.lastAmountFor(db, rice)).toMatchObject({ amountValue: '120', amountUnit: 'g' });
    expect(foods.lastAmountFor(db, 'nope')).toBeNull();
  });

  it('lists the user’s own foods and the days that have entries', () => {
    const { db, rice } = seeded();
    customFood(db, 'My granola', { energy_kcal: '450' });
    expect(foods.myFoods(db).map((f) => f.name)).toEqual(['My granola']);
    logRice(db, rice, '150', new Date(Date.now() - 86_400_000));
    logRice(db, rice, '150');
    expect(entries.loggedDates(db, '2000-01-01', '2999-01-01')).toHaveLength(2);
  });

  it('lists logged days newest first, inside the window only, skipping days whose entries are all deleted', () => {
    const { db, rice } = seeded();
    const noon = (date: string) => new Date(`${date}T12:00:00`);
    logRice(db, rice, '100', noon('2024-03-01'));
    logRice(db, rice, '100', noon('2024-03-02'));
    logRice(db, rice, '100', noon('2024-03-02'), 'dinner');
    const gone = logRice(db, rice, '100', noon('2024-03-03'));
    logRice(db, rice, '100', noon('2024-03-05'));
    entries.deleteEntry(db, gone);
    expect(entries.loggedDates(db, '2024-03-01', '2024-03-04')).toEqual(['2024-03-02', '2024-03-01']);
    expect(entries.loggedDates(db, '2024-04-01', '2024-04-30')).toEqual([]);
  });

  it('keeps myFoods to the user’s own live foods, sorted by name and capped by the limit', () => {
    const { db } = seeded();
    customFood(db, 'Zucchini bake', { energy_kcal: '90' });
    customFood(db, 'Apple crumble', { energy_kcal: '250' });
    const gone = customFood(db, 'Old shake', { energy_kcal: '120' });
    foods.softDeleteFood(db, gone);
    expect(foods.myFoods(db).map((f) => f.name)).toEqual(['Apple crumble', 'Zucchini bake']);
    expect(foods.myFoods(db, 1).map((f) => f.name)).toEqual(['Apple crumble']);
  });

  it('reads a range for the history charts', () => {
    const { db, rice } = seeded();
    logRice(db, rice, '150', new Date(Date.now() - 86_400_000));
    logRice(db, rice, '100');
    const rows = entries.entriesForRange(db, '2000-01-01', '2999-01-01');
    expect(rows).toHaveLength(2);
    expect(dayTotals(rows).total.values.energy_kcal).toBe('307.5');
  });

  it('reads a range inclusively in date then time order, skipping deleted entries and other days', () => {
    const { db, rice } = seeded();
    const at = (day: string, hour: number) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`);
    logRice(db, rice, '300', at('2024-03-03', 9));
    logRice(db, rice, '200', at('2024-03-02', 18));
    logRice(db, rice, '100', at('2024-03-02', 8));
    const gone = logRice(db, rice, '400', at('2024-03-02', 12));
    logRice(db, rice, '500', at('2024-03-01', 12));
    logRice(db, rice, '600', at('2024-03-04', 12));
    entries.deleteEntry(db, gone);

    const rows = entries.entriesForRange(db, '2024-03-02', '2024-03-03');
    expect(rows.map((r) => [r.localDate, r.grams])).toEqual([
      ['2024-03-02', '100'],
      ['2024-03-02', '200'],
      ['2024-03-03', '300'],
    ]);
  });
});

describe('water', () => {
  it('adds, totals and removes water', () => {
    const { db } = freshDb();
    const today = localDateOf();
    water.addWater(db, 250);
    const second = water.addWater(db, 500);
    expect(water.waterTotalMl(db, today)).toBe(750);
    expect(water.waterForDate(db, today)).toHaveLength(2);

    water.deleteWater(db, second);
    expect(water.waterTotalMl(db, today)).toBe(250);
    expect(water.waterTotalsForRange(db, '2000-01-01', '2999-01-01')[today]).toBe(250);
  });

  it('totals a date range inclusively per day, skipping deleted entries and days outside it', () => {
    const { db } = freshDb();
    const noon = (date: string) => new Date(`${date}T12:00:00`);
    water.addWater(db, 250, noon('2024-03-01'));
    water.addWater(db, 300, noon('2024-03-02'));
    water.addWater(db, 200, noon('2024-03-02'));
    const removed = water.addWater(db, 500, noon('2024-03-03'));
    water.addWater(db, 750, noon('2024-03-04'));
    water.deleteWater(db, removed);

    expect(water.waterTotalsForRange(db, '2024-03-02', '2024-03-03')).toEqual({ '2024-03-02': 500 });
    expect(water.waterTotalsForRange(db, '2024-03-01', '2024-03-04')).toEqual({
      '2024-03-01': 250,
      '2024-03-02': 500,
      '2024-03-04': 750,
    });
    expect(water.waterTotalsForRange(db, '2024-03-05', '2024-03-09')).toEqual({});
  });

  it('ignores deleting an unknown or already-deleted water entry instead of queueing a tombstone', () => {
    const { db } = freshDb();
    const id = water.addWater(db, 250);
    water.deleteWater(db, id);
    const queued = outbox.pendingCount(db);
    water.deleteWater(db, id);
    water.deleteWater(db, 'no-such-entry');
    expect(outbox.pendingCount(db)).toBe(queued);
  });

  it('restores a deleted water entry and queues an upsert, but ignores live or unknown ids', () => {
    const { db } = freshDb();
    const id = water.addWater(db, 250);
    water.restoreWater(db, id);
    water.restoreWater(db, 'no-such-entry');
    expect(outbox.pending(db)).toHaveLength(1);

    water.deleteWater(db, id);
    expect(water.waterForDate(db, localDateOf())).toHaveLength(0);
    water.restoreWater(db, id);
    expect(water.waterForDate(db, localDateOf()).map((e) => e.id)).toEqual([id]);
    expect(outbox.pending(db).at(-1)).toMatchObject({ rowId: id, op: 'upsert' });
  });

  it('rejects amounts the sync contract would refuse, without queueing anything', () => {
    const { db } = freshDb();
    for (const bad of [0, -250, 5001, 250.5, Number.NaN]) {
      expect(() => water.addWater(db, bad)).toThrow(RangeError);
    }
    expect(water.addWater(db, 5000)).toBeTruthy();
    expect(outbox.pending(db)).toHaveLength(1);
  });

  it('reports zero for a day with no water', () => {
    const { db } = freshDb();
    expect(water.waterTotalMl(db, '2020-01-01')).toBe(0);
  });

  it('queues water writes and deletes for sync', () => {
    const { db } = freshDb();
    const id = water.addWater(db, 250);
    water.deleteWater(db, id);
    expect(outbox.pending(db).map((r) => [r.tableName, r.rowId, r.op])).toEqual([
      ['water_entry', id, 'upsert'],
      ['water_entry', id, 'delete'],
    ]);
  });

  it('seeds quick-add presets once', () => {
    const { db } = freshDb();
    water.ensureDefaultPresets(db);
    water.ensureDefaultPresets(db);
    expect(water.presets(db).map((p) => p.amountMl)).toEqual([250, 500, 750]);
  });

  it('queues each seeded preset for sync exactly once', () => {
    const { db } = freshDb();
    water.ensureDefaultPresets(db);
    water.ensureDefaultPresets(db);
    const queued = outbox.pending(db);
    expect(queued.map((r) => [r.tableName, r.op])).toEqual(water.DEFAULT_PRESETS.map(() => ['water_preset', 'upsert']));
    expect(new Set(queued.map((r) => r.rowId))).toEqual(new Set(water.presets(db).map((p) => p.id)));
  });

  it("lists a day's water oldest first and leaves out deleted entries", () => {
    const { db } = freshDb();
    const at = (time: string) => new Date(`2024-03-02T${time}`);
    water.addWater(db, 300, at('18:00:00'));
    const gone = water.addWater(db, 999, at('12:00:00'));
    water.addWater(db, 250, at('08:00:00'));
    water.deleteWater(db, gone);

    expect(water.waterForDate(db, '2024-03-02').map((w) => w.amountMl)).toEqual([250, 300]);
  });

  it('lists presets by position, leaves out deleted ones and does not reseed over them', () => {
    const { db } = freshDb();
    water.ensureDefaultPresets(db);
    const [glass] = water.presets(db);
    db.update(waterPreset).set({ deletedAt: 1 }).where(eq(waterPreset.id, glass!.id)).run();

    expect(water.presets(db).map((p) => p.label)).toEqual(['Bottle', 'Large bottle']);
    water.ensureDefaultPresets(db);
    expect(water.presets(db).map((p) => p.label)).toEqual(['Bottle', 'Large bottle']);
  });
});

describe('goals', () => {
  const targets = [
    { nutrientCode: 'energy_kcal' as const, kind: 'target' as const, value: '2100', valueLow: null, valueHigh: null, basis: 'absolute' as const },
    { nutrientCode: 'protein_g' as const, kind: 'target' as const, value: '25', valueLow: null, valueHigh: null, basis: 'pct_energy' as const },
  ];

  it('rejects two targets for the same nutrient without touching an existing profile', () => {
    const { db } = freshDb();
    goalsRepo.saveGoals(db, { waterTargetMl: 2500, targets, effectiveFrom: '2026-01-01' });
    expect(() =>
      goalsRepo.saveGoals(db, { waterTargetMl: 2000, targets: [targets[0]!, { ...targets[0]!, value: '1800' }], effectiveFrom: '2026-01-01' }),
    ).toThrow(RangeError);
    const stored = goalsRepo.goalsForDate(db, '2026-01-01')!;
    expect(stored.waterTargetMl).toBe(2500);
    expect(stored.targets).toHaveLength(2);
  });

  it('rejects water targets the sync contract would refuse, without writing anything', () => {
    const { db } = freshDb();
    for (const bad of [0, -500, 2500.5, Number.NaN]) {
      expect(() => goalsRepo.saveGoals(db, { waterTargetMl: bad, targets, effectiveFrom: '2026-01-01' })).toThrow(RangeError);
    }
    expect(goalsRepo.goalsForDate(db, '2026-01-01')).toBeNull();
  });

  it('rejects an effective date that is not a real calendar day, without writing anything', () => {
    const { db } = freshDb();
    for (const bad of ['', 'yesterday', '2026-1-1', '2026-02-30', '2026-13-01']) {
      expect(() => goalsRepo.saveGoals(db, { waterTargetMl: 2000, targets, effectiveFrom: bad as never })).toThrow(RangeError);
    }
    expect(goalsRepo.allGoalProfiles(db)).toHaveLength(0);
    expect(outbox.pendingCount(db)).toBe(0);
  });

  it('rejects unparseable, negative or inverted-range targets without writing anything', () => {
    const { db } = freshDb();
    const base = { nutrientCode: 'energy_kcal' as const, kind: 'range' as const, value: null, valueLow: null, valueHigh: null, basis: 'absolute' as const };
    for (const bad of [
      { ...base, kind: 'target' as const, value: 'abc' },
      { ...base, kind: 'target' as const, value: '-5' },
      { ...base, valueLow: '2000', valueHigh: '1500' },
    ]) {
      expect(() => goalsRepo.saveGoals(db, { waterTargetMl: null, targets: [bad], effectiveFrom: '2026-01-01' })).toThrow(RangeError);
    }
    expect(goalsRepo.goalsForDate(db, '2026-01-01')).toBeNull();
  });

  it('versions goals by date so past days keep their targets', () => {
    const { db } = freshDb();
    goalsRepo.saveGoals(db, { waterTargetMl: 2500, targets, effectiveFrom: '2026-01-01' });
    goalsRepo.saveGoals(db, { waterTargetMl: 3000, targets, effectiveFrom: '2026-06-01' });

    expect(goalsRepo.goalsForDate(db, '2026-03-01')!.waterTargetMl).toBe(2500);
    expect(goalsRepo.goalsForDate(db, '2026-09-01')!.waterTargetMl).toBe(3000);
    expect(goalsRepo.goalsForDate(db, '2025-12-31')).toBeNull();
    expect(goalsRepo.allGoalProfiles(db)).toHaveLength(2);
  });

  it('replaces the targets of a profile saved again the same day', () => {
    const { db } = freshDb();
    goalsRepo.saveGoals(db, { waterTargetMl: 2500, targets, effectiveFrom: '2026-01-01' });
    goalsRepo.saveGoals(db, { waterTargetMl: 2000, targets: [targets[0]!], effectiveFrom: '2026-01-01' });
    const profile = goalsRepo.goalsForDate(db, '2026-01-01')!;
    expect(profile.waterTargetMl).toBe(2000);
    expect(profile.targets).toHaveLength(1);
    expect(goalsRepo.allGoalProfiles(db)).toHaveLength(1);
  });

  it('queues each save for sync and reuses the profile id for a same-day re-save', () => {
    const { db } = freshDb();
    const first = goalsRepo.saveGoals(db, { waterTargetMl: 2500, targets, effectiveFrom: '2026-01-01' });
    const again = goalsRepo.saveGoals(db, { waterTargetMl: 2000, targets, effectiveFrom: '2026-01-01' });
    const other = goalsRepo.saveGoals(db, { waterTargetMl: null, targets: [], effectiveFrom: '2026-02-01' });

    expect(again).toBe(first);
    expect(other).not.toBe(first);
    expect(outbox.pending(db).map((row) => [row.tableName, row.rowId, row.op])).toEqual([
      ['goal_profile', first, 'upsert'],
      ['goal_profile', first, 'upsert'],
      ['goal_profile', other, 'upsert'],
    ]);
  });

  it('lists profiles oldest first and fills unused target bounds with null', () => {
    const { db } = freshDb();
    goalsRepo.saveGoals(db, { waterTargetMl: null, targets, effectiveFrom: '2026-06-01' });
    goalsRepo.saveGoals(db, { waterTargetMl: null, targets: [], effectiveFrom: '2026-01-01' });

    const profiles = goalsRepo.allGoalProfiles(db);
    expect(profiles.map((p) => p.effectiveFrom)).toEqual(['2026-01-01', '2026-06-01']);
    expect(profiles[0]!.targets).toEqual([]);
    expect(profiles[1]!.targets).toContainEqual(targets[0]);
  });

  it('resolves percent-of-energy targets when a day is read', () => {
    const { db, rice } = seeded();
    goalsRepo.saveGoals(db, { waterTargetMl: 2500, targets, effectiveFrom: '2000-01-01' });
    logRice(db, rice, '150');
    const day = readDay(db, localDateOf());
    const protein = day.progress.find((p) => p.nutrientCode === 'protein_g')!;
    expect(protein.reference).toBe('131.25');
    expect(protein.derivedFromPercent).toBe(true);
    expect(day.water.targetMl).toBe(2500);
  });

  it('reads a day with no goals at all', () => {
    const { db } = freshDb();
    const day = readDay(db, '2026-09-20');
    expect(day.progress).toEqual([]);
    expect(day.water).toMatchObject({ consumedMl: 0, targetMl: null });
  });
});

describe('outbox', () => {
  it('drains and clears', () => {
    const { db, rice } = seeded();
    const id = logRice(db, rice, '150');
    const rows = outbox.pending(db);
    expect(rows).toHaveLength(1);
    outbox.clear(db, rows.map((r) => r.seq));
    expect(outbox.pendingCount(db)).toBe(0);
    outbox.clear(db, []);

    logRice(db, rice, '100');
    outbox.clearFor(db, 'log_entry', id);
    expect(outbox.pendingCount(db)).toBe(1);
  });

  it('returns pending rows oldest first, capped by the limit', () => {
    const { db } = freshDb();
    outbox.enqueue(db, 'water_entry', 'a', 'upsert', 1);
    outbox.enqueue(db, 'water_entry', 'b', 'upsert', 2);
    outbox.enqueue(db, 'water_entry', 'c', 'delete', 3);
    expect(outbox.pending(db).map((r) => r.rowId)).toEqual(['a', 'b', 'c']);
    expect(outbox.pending(db, 2).map((r) => r.rowId)).toEqual(['a', 'b']);
    expect(outbox.pendingCount(db)).toBe(3);
  });

  it('clears every queued op for one row without touching others or other tables', () => {
    const { db } = freshDb();
    outbox.enqueue(db, 'water_entry', 'a', 'upsert');
    outbox.enqueue(db, 'water_entry', 'a', 'delete');
    outbox.enqueue(db, 'water_entry', 'b', 'upsert');
    outbox.enqueue(db, 'log_entry', 'a', 'upsert');
    outbox.clearFor(db, 'water_entry', 'a');
    expect(outbox.pending(db).map((r) => [r.tableName, r.rowId])).toEqual([
      ['water_entry', 'b'],
      ['log_entry', 'a'],
    ]);
  });
});
