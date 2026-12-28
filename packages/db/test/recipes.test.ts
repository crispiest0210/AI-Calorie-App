/**
 * Recipe math and bookkeeping. The arithmetic itself is proved in
 * packages/core; what matters here is that the stored nutrients always match
 * the ingredients, and that logging a recipe is just logging a food.
 */
import { describe, expect, it } from 'vitest';
import { localDateOf, totalOf } from '@nt/core';
import { eq } from 'drizzle-orm';
import { food, recipeIngredient, recipeMeta } from '../src/schema';
import { readDay } from '../src/day';
import * as entries from '../src/repositories/entries';
import * as foods from '../src/repositories/foods';
import * as outbox from '../src/repositories/outbox';
import * as recipes from '../src/repositories/recipes';
import { RELEASE_ID, catalogFood, freshDb } from './helpers';

const RICE = { energy_kcal: '130', protein_g: '2.7', carb_g: '28', fat_g: '0.3' };
const CHICKEN = { energy_kcal: '165', protein_g: '31', carb_g: '0', fat_g: '3.6' };

function kitchen() {
  const { db } = freshDb();
  const rice = catalogFood(db, 'Rice, cooked, NFS', RICE);
  const chicken = catalogFood(db, 'Chicken breast, roasted', CHICKEN);
  const id = recipes.createRecipe(db, { name: 'Chicken and rice', servings: '2', sourceReleaseId: RELEASE_ID });
  return { db, rice, chicken, id };
}

describe('recipes', () => {
  it('computes per-100 g from its ingredients', () => {
    const { db, rice, chicken, id } = kitchen();
    recipes.addIngredient(db, id, rice, '200');
    recipes.addIngredient(db, id, chicken, '300');

    const view = recipes.readRecipe(db, id)!;
    expect(view.computed!.cookedGrams).toBe('500');
    // (200x130 + 300x165) / 100 = 755 kcal over 500 g
    expect(view.computed!.per100g.energy_kcal).toBe('151');

    const stored = foods.foodDetail(db, id)!;
    expect(stored.nutrientsPer100g.energy_kcal).toBe('151');
    expect(stored.qualityTier).toBe('computed');
  });

  it('generates a serving portion from the yield', () => {
    const { db, rice, chicken, id } = kitchen();
    recipes.addIngredient(db, id, rice, '200');
    recipes.addIngredient(db, id, chicken, '300');
    expect(foods.foodDetail(db, id)!.portions).toEqual([
      { id: expect.any(String), label: '1 serving', gramWeight: '250', source: 'user' },
    ]);
  });

  it('rejects ingredient weights that are not positive numbers', () => {
    const { db, rice, id } = kitchen();
    for (const bad of ['0', '-5', 'abc', '']) {
      expect(() => recipes.addIngredient(db, id, rice, bad)).toThrow(RangeError);
    }
    const ingredient = recipes.addIngredient(db, id, rice, '200');
    expect(() => recipes.updateIngredient(db, id, ingredient, '0')).toThrow(RangeError);
    expect(recipes.readRecipe(db, id)!.ingredients).toHaveLength(1);
    expect(recipes.readRecipe(db, id)!.ingredients[0]!.grams).toBe('200');
  });

  it('recomputes when an ingredient changes, is added or removed', () => {
    const { db, rice, chicken, id } = kitchen();
    const riceIngredient = recipes.addIngredient(db, id, rice, '200');
    expect(foods.foodDetail(db, id)!.nutrientsPer100g.energy_kcal).toBe('130');

    recipes.addIngredient(db, id, chicken, '300');
    expect(foods.foodDetail(db, id)!.nutrientsPer100g.energy_kcal).toBe('151');

    // 400 g rice at 130 plus 300 g chicken at 165, over 700 g.
    recipes.updateIngredient(db, id, riceIngredient, '400');
    expect(foods.foodDetail(db, id)!.nutrientsPer100g.energy_kcal).toBe('145');

    recipes.removeIngredient(db, id, riceIngredient);
    expect(foods.foodDetail(db, id)!.nutrientsPer100g.energy_kcal).toBe('165');
  });

  it('follows the cooked weight when reduction concentrates it', () => {
    const { db, rice, chicken, id } = kitchen();
    recipes.addIngredient(db, id, rice, '200');
    recipes.addIngredient(db, id, chicken, '300');
    recipes.updateRecipe(db, id, { totalCookedGrams: '400' });

    const view = recipes.readRecipe(db, id)!;
    expect(view.computed!.per100g.energy_kcal).toBe('188.75');
    expect(foods.foodDetail(db, id)!.portions[0]!.gramWeight).toBe('200');
  });

  it('drops a nutrient any ingredient does not report, and says which', () => {
    const { db, chicken, id } = kitchen();
    const partial = catalogFood(db, 'Mystery sauce', { energy_kcal: '90' });
    recipes.addIngredient(db, id, chicken, '100');
    recipes.addIngredient(db, id, partial, '50');

    const view = recipes.readRecipe(db, id)!;
    expect(view.computed!.per100g.protein_g).toBeUndefined();
    expect(view.incompleteCodes).toContain('protein_g');
    expect(foods.foodDetail(db, id)!.nutrientsPer100g.protein_g).toBeUndefined();
  });

  it('has no nutrients until it has an ingredient', () => {
    const { db, id } = kitchen();
    const view = recipes.readRecipe(db, id)!;
    expect(view.computed).toBeNull();
    expect(foods.foodDetail(db, id)!.nutrientsPer100g).toEqual({});
  });

  it('is logged like any other food, snapshot and all', () => {
    const { db, rice, chicken, id } = kitchen();
    recipes.addIngredient(db, id, rice, '200');
    recipes.addIngredient(db, id, chicken, '300');

    const detail = foods.foodDetail(db, id)!;
    const serving = detail.portions[0]!;
    entries.logFood(db, {
      foodId: id,
      foodName: detail.name,
      sourceReleaseId: detail.sourceReleaseId,
      mealSlot: 'dinner',
      amountValue: '1',
      amountUnit: 'portion',
      portionId: serving.id,
      grams: serving.gramWeight,
      gramsProvenance: 'portion',
      nutrientsPer100g: detail.nutrientsPer100g,
    });

    const day = readDay(db, localDateOf());
    expect(totalOf(day.totals.total, 'energy_kcal')).toBe('377.5');

    // Changing the recipe afterwards must not move a logged day, and must not
    // break the entry's reference to the serving it was logged against.
    recipes.updateIngredient(db, id, recipes.readRecipe(db, id)!.ingredients[0]!.id, '1000');
    expect(totalOf(readDay(db, localDateOf()).totals.total, 'energy_kcal')).toBe('377.5');
    expect(readDay(db, localDateOf()).entries[0]!.portionLabel).toBe('1 serving');
    expect(foods.foodDetail(db, id)!.portions[0]!.id).toBe(serving.id);
  });

  it('rejects servings and cooked weights that are not positive numbers', () => {
    const { db, id } = kitchen();
    for (const servings of ['0', '-2', '', 'abc']) {
      expect(() => recipes.updateRecipe(db, id, { servings })).toThrow(RangeError);
    }
    expect(() => recipes.updateRecipe(db, id, { totalCookedGrams: '0' })).toThrow(RangeError);
    expect(() => recipes.createRecipe(db, { name: 'Soup', servings: '0', sourceReleaseId: RELEASE_ID })).toThrow(RangeError);
    recipes.updateRecipe(db, id, { totalCookedGrams: null });
  });

  it('rejects a blank recipe name, which the sync contract would refuse', () => {
    const { db, id } = kitchen();
    for (const name of ['', '   ']) {
      expect(() => recipes.createRecipe(db, { name, servings: '2', sourceReleaseId: RELEASE_ID })).toThrow(RangeError);
      expect(() => recipes.updateRecipe(db, id, { name })).toThrow(RangeError);
    }
    expect(foods.foodDetail(db, id)!.name).toBe('Chicken and rice');
  });

  it('queues the recipe for sync on every change', () => {
    const { db, rice, id } = kitchen();
    recipes.addIngredient(db, id, rice, '200');
    recipes.updateRecipe(db, id, { servings: '4' });
    const queued = outbox.pending(db).filter((row) => row.rowId === id);
    expect(queued.length).toBeGreaterThanOrEqual(2);
    expect(queued.every((row) => row.tableName === 'food')).toBe(true);
  });

  it('ignores edits to an unknown recipe or ingredient instead of queueing an upsert', () => {
    const { db, rice, id } = kitchen();
    const ingredient = recipes.addIngredient(db, id, rice, '200');
    const queued = outbox.pendingCount(db);
    recipes.updateRecipe(db, 'no-such-recipe', { servings: '4' });
    recipes.updateRecipe(db, rice, { name: 'Not a recipe' });
    recipes.updateIngredient(db, id, 'no-such-ingredient', '100');
    recipes.removeIngredient(db, id, 'no-such-ingredient');
    recipes.updateIngredient(db, 'other-recipe', ingredient, '999');
    recipes.removeIngredient(db, 'other-recipe', ingredient);
    expect(outbox.pendingCount(db)).toBe(queued);
    expect(recipes.readRecipe(db, id)!.ingredients[0]!.grams).toBe('200');
  });

  it('changes only the fields in the patch', () => {
    const { db, id } = kitchen();
    recipes.updateRecipe(db, id, { totalCookedGrams: '500' });
    recipes.updateRecipe(db, id, { name: 'Renamed' });
    expect(recipes.readRecipe(db, id)).toMatchObject({ name: 'Renamed', servings: '2', totalCookedGrams: '500' });
    recipes.updateRecipe(db, id, { servings: '4' });
    expect(recipes.readRecipe(db, id)).toMatchObject({ name: 'Renamed', servings: '4', totalCookedGrams: '500' });
  });

  it('reads no recipe for an unknown id or a food that is not a recipe', () => {
    const { db, rice } = kitchen();
    expect(recipes.readRecipe(db, 'no-such-recipe')).toBeNull();
    expect(recipes.readRecipe(db, rice)).toBeNull();
  });

  it('clears the cooked weight with null and goes back to the ingredient total', () => {
    const { db, rice, id } = kitchen();
    recipes.addIngredient(db, id, rice, '200');
    recipes.updateRecipe(db, id, { totalCookedGrams: '100' });
    expect(recipes.readRecipe(db, id)!.computed!.cookedGrams).toBe('100');
    recipes.updateRecipe(db, id, { totalCookedGrams: null });
    expect(recipes.readRecipe(db, id)!.computed!.cookedGrams).toBe('200');
  });

  it('refuses to add an ingredient to a deleted recipe', () => {
    const { db, rice, id } = kitchen();
    foods.softDeleteFood(db, id);
    const queued = outbox.pendingCount(db);
    expect(() => recipes.addIngredient(db, id, rice, '200')).toThrow(/not found/);
    expect(outbox.pendingCount(db)).toBe(queued);
  });

  it('refuses an ingredient cycle through another recipe', () => {
    const { db, rice, id: a } = kitchen();
    const b = recipes.createRecipe(db, { name: 'Sauce', servings: '1', sourceReleaseId: RELEASE_ID });
    recipes.addIngredient(db, b, rice, '50');
    recipes.addIngredient(db, a, b, '100');
    const queued = outbox.pendingCount(db);
    expect(() => recipes.addIngredient(db, b, a, '100')).toThrow(/contains it/);
    expect(recipes.readRecipe(db, b)!.ingredients).toHaveLength(1);
    expect(outbox.pendingCount(db)).toBe(queued);
  });

  it('allows a shared sub-recipe reached twice, since that is a diamond and not a cycle', () => {
    const { db, rice, id: top } = kitchen();
    const shared = recipes.createRecipe(db, { name: 'Stock', servings: '1', sourceReleaseId: RELEASE_ID });
    recipes.addIngredient(db, shared, rice, '50');
    const left = recipes.createRecipe(db, { name: 'Left', servings: '1', sourceReleaseId: RELEASE_ID });
    const right = recipes.createRecipe(db, { name: 'Right', servings: '1', sourceReleaseId: RELEASE_ID });
    recipes.addIngredient(db, left, shared, '100');
    recipes.addIngredient(db, right, shared, '100');
    const both = recipes.createRecipe(db, { name: 'Both', servings: '1', sourceReleaseId: RELEASE_ID });
    recipes.addIngredient(db, both, left, '100');
    recipes.addIngredient(db, both, right, '100');
    recipes.addIngredient(db, top, both, '100');
    expect(recipes.readRecipe(db, top)!.ingredients).toHaveLength(1);
  });

  it('refuses a recipe as its own ingredient and unknown or deleted ingredient foods', () => {
    const { db, rice, id } = kitchen();
    foods.softDeleteFood(db, rice);
    const queued = outbox.pendingCount(db);
    expect(() => recipes.addIngredient(db, id, id, '100')).toThrow(/itself/);
    expect(() => recipes.addIngredient(db, id, 'no-such-food', '100')).toThrow(/not found/);
    expect(() => recipes.addIngredient(db, id, rice, '100')).toThrow(/not found/);
    expect(recipes.readRecipe(db, id)!.ingredients).toHaveLength(0);
    expect(outbox.pendingCount(db)).toBe(queued);
  });

  it('does not rename, re-serve or queue a deleted recipe', () => {
    const { db, rice, id } = kitchen();
    recipes.addIngredient(db, id, rice, '100');
    foods.softDeleteFood(db, id);
    const queued = outbox.pendingCount(db);
    recipes.updateRecipe(db, id, { name: 'Revived', servings: '9' });
    expect(outbox.pendingCount(db)).toBe(queued);
    expect(db.select().from(food).where(eq(food.id, id)).get()!.name).toBe('Chicken and rice');
    expect(db.select().from(recipeMeta).where(eq(recipeMeta.foodId, id)).get()!.servings).toBe('2');
  });

  it('does not queue a sync op when updating or removing an ingredient of a deleted recipe', () => {
    const { db, rice, id } = kitchen();
    const ingredientId = recipes.addIngredient(db, id, rice, '100');
    foods.softDeleteFood(db, id);
    const queued = outbox.pendingCount(db);
    recipes.updateIngredient(db, id, ingredientId, '200');
    recipes.removeIngredient(db, id, ingredientId);
    expect(outbox.pendingCount(db)).toBe(queued);
  });

  it('refuses to delete a food that a live recipe uses, until the recipe is gone', () => {
    const { db, rice, id } = kitchen();
    recipes.addIngredient(db, id, rice, '200');
    const queued = outbox.pendingCount(db);
    expect(() => foods.softDeleteFood(db, rice)).toThrow(foods.FoodInUseError);
    expect(foods.foodDetail(db, rice)).not.toBeNull();
    expect(recipes.readRecipe(db, id)!.ingredients).toHaveLength(1);
    expect(outbox.pendingCount(db)).toBe(queued);

    foods.softDeleteFood(db, id);
    foods.softDeleteFood(db, rice);
    expect(foods.foodDetail(db, rice)).toBeNull();
  });

  it('lists recipes and ignores a deleted one', () => {
    const { db, rice, id } = kitchen();
    recipes.addIngredient(db, id, rice, '200');
    expect(recipes.listRecipes(db).map((r) => r.id)).toEqual([id]);
    foods.softDeleteFood(db, id);
    expect(recipes.listRecipes(db)).toEqual([]);
    expect(recipes.readRecipe(db, 'not-a-recipe')).toBeNull();
    expect(recipes.readRecipe(db, rice)).toBeNull();
  });

  it('skips an ingredient whose food was deleted on another device', () => {
    const { db, rice, id } = kitchen();
    recipes.addIngredient(db, id, rice, '200');
    // softDeleteFood refuses this, but a pulled tombstone can still arrive.
    db.update(food).set({ deletedAt: 1 }).where(eq(food.id, rice)).run();
    expect(recipes.readRecipe(db, id)!.ingredients).toEqual([]);
  });

  it('reads unreadable servings and cooked weight as 1 serving and no cooked weight', () => {
    const { db, rice, id } = kitchen();
    recipes.addIngredient(db, id, rice, '200');
    db.update(recipeMeta).set({ servings: 'abc', totalCookedGrams: '-5' }).where(eq(recipeMeta.foodId, id)).run();
    const view = recipes.readRecipe(db, id)!;
    expect(view.servings).toBe('1');
    expect(view.totalCookedGrams).toBeNull();
  });

  it('reads a recipe with no meta row as 1 serving and no cooked weight', () => {
    const { db, rice, id } = kitchen();
    recipes.addIngredient(db, id, rice, '200');
    db.delete(recipeMeta).where(eq(recipeMeta.foodId, id)).run();
    const view = recipes.readRecipe(db, id)!;
    expect(view.servings).toBe('1');
    expect(view.totalCookedGrams).toBeNull();
    expect(view.computed).not.toBeNull();
  });

  it('skips an ingredient whose stored grams are unreadable instead of failing the recipe', () => {
    const { db, rice, chicken, id } = kitchen();
    const bad = recipes.addIngredient(db, id, rice, '200');
    recipes.addIngredient(db, id, chicken, '300');
    db.update(recipeIngredient).set({ grams: 'abc' }).where(eq(recipeIngredient.id, bad)).run();
    const view = recipes.readRecipe(db, id)!;
    expect(view.ingredients.map((i) => i.ingredientFoodId)).toEqual([chicken]);
  });
});
