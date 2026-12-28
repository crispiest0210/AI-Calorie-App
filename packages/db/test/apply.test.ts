import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { SyncRow } from '@nt/core';
import * as outbox from '../src/repositories/outbox';
import { applyRow } from '../src/sync/apply';
import { foodNutrient, foodPortion, goalProfile, goalTarget, logEntry, recipeIngredient, recipeMeta, waterEntry, waterPreset } from '../src/schema';
import { RELEASE_ID, catalogFood, freshDb } from './helpers';

const context = { userSourceReleaseId: RELEASE_ID };
const ID = '11111111-1111-4111-8111-111111111111';
const PORTION = '22222222-2222-4222-8222-222222222222';

function apply(db: ReturnType<typeof freshDb>['db'], change: SyncRow, serverRev: number): void {
  db.transaction((tx) => applyRow(tx, { ...change, serverRev }, context));
}

describe('applyRow', () => {
  it('upserts water rows with the server revision and never enqueues them', () => {
    const { db } = freshDb();
    const entry = { id: ID, localDate: '2026-03-01', loggedAt: 1000, amountMl: 250, updatedAt: 5, deletedAt: null };
    apply(db, { table: 'water_entry', row: entry }, 3);
    apply(db, { table: 'water_entry', row: { ...entry, amountMl: 500, updatedAt: 9 } }, 4);
    apply(db, { table: 'water_preset', row: { id: PORTION, label: null, amountMl: 330, position: 1, updatedAt: 5, deletedAt: 7 } }, 6);

    const rows = db.select().from(waterEntry).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amountMl: 500, serverRev: 4, updatedAt: 9 });
    expect(db.select().from(waterPreset).get()).toMatchObject({ amountMl: 330, serverRev: 6, deletedAt: 7 });
    expect(outbox.pendingCount(db)).toBe(0);
  });

  it('replaces a goal profile’s targets wholesale', () => {
    const { db } = freshDb();
    const target = (nutrientCode: string, value: string) => ({ nutrientCode, kind: 'target' as const, value, valueLow: null, valueHigh: null, basis: 'absolute' as const });
    const profile = { id: ID, effectiveFrom: '2026-03-01', waterTargetMl: 2000, updatedAt: 1, deletedAt: null };
    apply(db, { table: 'goal_profile', row: { ...profile, targets: [target('energy_kcal', '2000'), target('protein_g', '100')] } as never }, 1);
    apply(db, { table: 'goal_profile', row: { ...profile, targets: [target('energy_kcal', '1800')] } as never }, 2);

    expect(db.select().from(goalProfile).get()).toMatchObject({ waterTargetMl: 2000, serverRev: 2 });
    const targets = db.select().from(goalTarget).where(eq(goalTarget.goalProfileId, ID)).all();
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({ nutrientCode: 'energy_kcal', value: '1800' });
  });

  it('stores a target that omits its unused value fields as null', () => {
    const { db } = freshDb();
    const profile = { id: ID, effectiveFrom: '2026-03-01', waterTargetMl: null, updatedAt: 1, deletedAt: null };
    const minFiber = { nutrientCode: 'fiber_g', kind: 'min' as const, valueLow: '25', basis: 'absolute' as const };
    apply(db, { table: 'goal_profile', row: { ...profile, targets: [minFiber] } as never }, 1);
    expect(db.select().from(goalTarget).where(eq(goalTarget.goalProfileId, ID)).get()).toMatchObject({
      nutrientCode: 'fiber_g', value: null, valueLow: '25', valueHigh: null,
    });
  });

  it('replaces a food’s nutrients and portions and points it at the user release', () => {
    const { db } = freshDb();
    const food = (nutrients: { nutrientCode: string; amountPer100g: string; derivation: string }[], portions: { id: string; label: string; gramWeight: string; source: string; position: number }[]) =>
      ({
        id: ID, updatedAt: 1, deletedAt: null, kind: 'custom', name: 'Oats', brand: null, gtin: null, qualityTier: 'label',
        sourceRef: null, densityGPerMl: null, nutrients, portions, recipe: null,
      }) as never;
    apply(db, { table: 'food', row: food([{ nutrientCode: 'energy_kcal', amountPer100g: '380', derivation: 'reported' }, { nutrientCode: 'protein_g', amountPer100g: '13', derivation: 'reported' }], [{ id: PORTION, label: 'cup', gramWeight: '80', source: 'user', position: 0 }]) }, 1);
    apply(db, { table: 'food', row: food([{ nutrientCode: 'energy_kcal', amountPer100g: '370', derivation: 'reported' }], []) }, 2);

    const nutrients = db.select().from(foodNutrient).where(eq(foodNutrient.foodId, ID)).all();
    expect(nutrients).toHaveLength(1);
    expect(nutrients[0]).toMatchObject({ nutrientCode: 'energy_kcal', amountPer100g: '370' });
    expect(db.select().from(foodPortion).where(eq(foodPortion.foodId, ID)).all()).toHaveLength(0);
    expect(outbox.pendingCount(db)).toBe(0);
  });

  it('upserts a log entry with serialized nutrient maps, the server revision, and no outbox row', () => {
    const { db } = freshDb();
    const entry = {
      id: ID, updatedAt: 5, deletedAt: null, localDate: '2026-03-01', loggedAt: 1000, tzOffsetMin: -480, mealSlot: 'lunch',
      entryKind: 'quick_add', foodId: null, amountValue: '300', amountUnit: 'kcal', portionId: null, grams: null,
      gramsProvenance: 'user', foodNameSnapshot: 'Soup', sourceReleaseId: null,
      nutrientsPer100g: null, nutrientsAbsolute: { energy_kcal: '300' }, note: null,
    };
    apply(db, { table: 'log_entry', row: entry } as never, 3);
    apply(db, { table: 'log_entry', row: { ...entry, updatedAt: 9, note: 'late', nutrientsAbsolute: { energy_kcal: '350' } } } as never, 4);

    const rows = db.select().from(logEntry).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ note: 'late', serverRev: 4, updatedAt: 9, nutrientsPer100g: null });
    expect(JSON.parse(rows[0]!.nutrientsAbsolute!)).toEqual({ energy_kcal: '350' });
    expect(outbox.pendingCount(db)).toBe(0);
  });

  it('serializes a food-based log entry and updates its per-100g map on a later pull', () => {
    const { db } = freshDb();
    const foodId = catalogFood(db, 'Oats', { energy_kcal: '380' });
    const entry = {
      id: ID, updatedAt: 5, deletedAt: null, localDate: '2026-03-01', loggedAt: 1000, tzOffsetMin: -480, mealSlot: 'lunch',
      entryKind: 'food', foodId, amountValue: '50', amountUnit: 'g', portionId: null, grams: '50',
      gramsProvenance: 'user', foodNameSnapshot: 'Oats', sourceReleaseId: RELEASE_ID,
      nutrientsPer100g: { energy_kcal: '380' }, nutrientsAbsolute: null, note: null,
    };
    apply(db, { table: 'log_entry', row: entry } as never, 1);
    let row = db.select().from(logEntry).get()!;
    expect(JSON.parse(row.nutrientsPer100g!)).toEqual({ energy_kcal: '380' });
    expect(row.nutrientsAbsolute).toBeNull();

    apply(db, { table: 'log_entry', row: { ...entry, updatedAt: 9, nutrientsPer100g: { energy_kcal: '400' } } } as never, 2);
    row = db.select().from(logEntry).get()!;
    expect(JSON.parse(row.nutrientsPer100g!)).toEqual({ energy_kcal: '400' });
    expect(row.nutrientsAbsolute).toBeNull();
    expect(row.serverRev).toBe(2);
  });

  it('replaces a recipe’s ingredients wholesale and updates its meta', () => {
    const { db } = freshDb();
    const base = catalogFood(db, 'Carrot', { energy_kcal: '41' });
    const ingredient = (id: string, grams: string, position: number) => ({ id, ingredientFoodId: base, grams, position });
    const food = (recipe: unknown) =>
      ({
        id: ID, updatedAt: 1, deletedAt: null, kind: 'recipe', name: 'Stew', brand: null, gtin: null, qualityTier: 'label',
        sourceRef: null, densityGPerMl: null, nutrients: [], portions: [], recipe,
      }) as never;
    apply(db, { table: 'food', row: food({ servings: '4', totalCookedGrams: '1000', ingredients: [ingredient('33333333-3333-4333-8333-333333333333', '200', 0), ingredient('44444444-4444-4444-8444-444444444444', '300', 1)] }) }, 1);
    apply(db, { table: 'food', row: food({ servings: '2', totalCookedGrams: '800', ingredients: [ingredient('44444444-4444-4444-8444-444444444444', '250', 0)] }) }, 2);

    expect(db.select().from(recipeMeta).where(eq(recipeMeta.foodId, ID)).get()).toMatchObject({ servings: '2', totalCookedGrams: '800' });
    const rows = db.select().from(recipeIngredient).where(eq(recipeIngredient.recipeFoodId, ID)).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ grams: '250', position: 0, serverRev: 2 });
  });
});
