import { describe, expect, it } from 'vitest';
import { uuidv7 } from '@nt/core';
import { entries, goals, recipes, water } from '../src';
import { serializeRow } from '../src/sync/serialize';
import { catalogFood, customFood, freshDb, RELEASE_ID } from './helpers';

describe('serializeRow', () => {
  it('returns null for a row that has vanished', () => {
    const { db } = freshDb();
    for (const table of ['log_entry', 'water_entry', 'water_preset', 'goal_profile', 'food'] as const) {
      expect(serializeRow(db, table, uuidv7())).toBeNull();
    }
  });

  it('never serializes catalog foods, which are server-owned', () => {
    const { db } = freshDb();
    const id = catalogFood(db, 'Rice, cooked', { energy_kcal: '130' });
    expect(serializeRow(db, 'food', id)).toBeNull();
  });

  it('ships a custom food with its nutrients and no recipe block', () => {
    const { db } = freshDb();
    const id = customFood(db, 'My granola', { energy_kcal: '450', protein_g: '10' });
    const wire = serializeRow(db, 'food', id);
    expect(wire?.table).toBe('food');
    const row = (wire as { row: { kind: string; name: string; recipe: unknown; nutrients: { nutrientCode: string }[] } }).row;
    expect(row).toMatchObject({ kind: 'custom', name: 'My granola', recipe: null });
    expect(row.nutrients.map((n) => n.nutrientCode).sort()).toEqual(['energy_kcal', 'protein_g']);
  });

  it('ships a goal profile with all of its targets', () => {
    const { db } = freshDb();
    const id = goals.saveGoals(db, {
      waterTargetMl: 2500,
      effectiveFrom: '2026-02-01',
      targets: [
        { nutrientCode: 'protein_g', kind: 'target', value: '120', basis: 'absolute' },
        { nutrientCode: 'fiber_g', kind: 'range', valueLow: '20', valueHigh: '40', basis: 'absolute' },
      ] as never,
    });
    const wire = serializeRow(db, 'goal_profile', id) as { table: string; row: { effectiveFrom: string; waterTargetMl: number; deletedAt: unknown; targets: Record<string, unknown>[] } };
    expect(wire.table).toBe('goal_profile');
    expect(wire.row).toMatchObject({ effectiveFrom: '2026-02-01', waterTargetMl: 2500, deletedAt: null });
    const byCode = Object.fromEntries(wire.row.targets.map((t) => [t.nutrientCode as string, t]));
    expect(Object.keys(byCode).sort()).toEqual(['fiber_g', 'protein_g']);
    expect(byCode.protein_g).toMatchObject({ kind: 'target', value: '120', basis: 'absolute' });
    expect(byCode.fiber_g).toMatchObject({ kind: 'range', valueLow: '20', valueHigh: '40' });
  });

  it('ships a recipe with servings, cooked grams and ingredients in order', () => {
    const { db } = freshDb();
    const rice = catalogFood(db, 'Rice, cooked', { energy_kcal: '130' });
    const chicken = catalogFood(db, 'Chicken, roasted', { energy_kcal: '165' });
    const id = recipes.createRecipe(db, { name: 'Chicken and rice', servings: '2', totalCookedGrams: '450', sourceReleaseId: RELEASE_ID });
    recipes.addIngredient(db, id, rice, '200');
    recipes.addIngredient(db, id, chicken, '300');
    const wire = serializeRow(db, 'food', id) as { row: { kind: string; recipe: { servings: string; totalCookedGrams: string; ingredients: { ingredientFoodId: string; grams: string; position: number }[] } } };
    expect(wire.row.kind).toBe('recipe');
    expect(wire.row.recipe).toMatchObject({ servings: '2', totalCookedGrams: '450' });
    expect(wire.row.recipe.ingredients.map((i) => [i.ingredientFoodId, i.grams])).toEqual([[rice, '200'], [chicken, '300']]);
    expect(wire.row.recipe.ingredients.map((i) => i.position)).toEqual([0, 1]);
  });

  it('ships a never-synced row with no update time as updatedAt 0', () => {
    const { db, sqlite } = freshDb();
    const id = customFood(db, 'My granola', { energy_kcal: '450' });
    sqlite.prepare('update food set updated_at = null where id = ?').run(id);
    expect(serializeRow(db, 'food', id)).toMatchObject({ row: { id, updatedAt: 0 } });
  });

  it('ships a preset with no update time as updatedAt 0', () => {
    const { db, sqlite } = freshDb();
    water.ensureDefaultPresets(db);
    const preset = water.presets(db)[0]!;
    sqlite.prepare('update water_preset set updated_at = null where id = ?').run(preset.id);
    expect(serializeRow(db, 'water_preset', preset.id)).toMatchObject({ row: { id: preset.id, updatedAt: 0 } });
  });

  it('shapes water and log entries, parsing stored nutrient JSON', () => {
    const { db } = freshDb();
    const waterId = water.addWater(db, 250, new Date('2026-03-01T12:00:00Z'));
    expect(serializeRow(db, 'water_entry', waterId)).toMatchObject({ table: 'water_entry', row: { id: waterId, amountMl: 250, deletedAt: null } });

    const foodId = catalogFood(db, 'Rice, cooked', { energy_kcal: '130' });
    const entryId = entries.logFood(db, {
      foodId,
      foodName: 'Rice, cooked',
      sourceReleaseId: RELEASE_ID,
      mealSlot: 'lunch',
      amountValue: '200',
      amountUnit: 'g',
      grams: '200',
      gramsProvenance: 'user',
      nutrientsPer100g: { energy_kcal: '130' },
    });
    const wire = serializeRow(db, 'log_entry', entryId) as { row: { nutrientsPer100g: Record<string, string> | null; grams: string } };
    expect(wire.row.grams).toBe('200');
    expect(wire.row.nutrientsPer100g).toEqual({ energy_kcal: '130' });
  });
});
