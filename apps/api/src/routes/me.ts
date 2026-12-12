/**
 * Export and account deletion (F14). Both are required before anyone other
 * than the builder uses this, and the privacy notice depends on them.
 */
import { ApiError } from '../errors';
import type { Sql } from '../db';
import type { ImageStore } from '../storage';

/** Deleting an account is irreversible, so the token must be freshly issued. */
export const REAUTH_WINDOW_SECONDS = 300;

/** Every table keyed by user_id; deleteAccount clears each. A test fails if a migration adds one that is missing here. */
export const USER_DATA_TABLES = [
  'log_entry', 'water_entry', 'water_preset', 'goal_profile', 'user_settings', 'idempotency_key', 'sync_watermark',
  'photo_analysis', 'photo_analysis_quota',
] as const;

export interface ExportDocument {
  version: 1;
  exportedAt: string;
  userId: string;
  logEntries: unknown[];
  waterEntries: unknown[];
  waterPresets: unknown[];
  goalProfiles: unknown[];
  userSettings: unknown[];
  customFoods: unknown[];
  /** Photo analyses with their items; the images themselves are not exported. */
  photoAnalyses: unknown[];
  /** The same log entries as CSV, for anything that reads spreadsheets. */
  csv: { logEntries: string };
}

function toCsv(rows: Record<string, unknown>[], columns: string[]): string {
  const escape = (value: unknown): string => {
    if (value === null || value === undefined) return '';
    let text = typeof value === 'object' ? JSON.stringify(value) : String(value);
    // Spreadsheets run text starting with these characters as a formula; user-typed names and notes must not.
    if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [columns.join(','), ...rows.map((row) => columns.map((c) => escape(row[c])).join(','))].join('\n');
}

export async function exportAll(sql: Sql, userId: string): Promise<ExportDocument> {
  const logEntries = (await sql.query(`select * from log_entry where user_id = $1 order by logged_at`, [userId])).rows;
  const waterEntries = (await sql.query(`select * from water_entry where user_id = $1 order by logged_at`, [userId])).rows;
  const waterPresets = (await sql.query(`select * from water_preset where user_id = $1 order by position`, [userId])).rows;
  const goalProfiles = (await sql.query(`select * from goal_profile where user_id = $1 order by effective_from`, [userId])).rows;
  const userSettings = (await sql.query(`select * from user_settings where user_id = $1`, [userId])).rows;
  const photoAnalyses = (
    await sql.query(
      `select a.*,
              coalesce((select json_agg(to_jsonb(i) order by i.position)
                        from photo_analysis_item i where i.analysis_id = a.id), '[]'::json) as items
       from photo_analysis a where a.user_id = $1 order by a.created_at`,
      [userId],
    )
  ).rows;
  const customFoods = (
    await sql.query(
      `select f.*,
              coalesce((select json_agg(json_build_object('nutrientCode', n.nutrient_code,
                                                          'amountPer100g', n.amount_per_100g::text,
                                                          'derivation', n.derivation))
                        from food_nutrient n where n.food_id = f.id), '[]'::json) as nutrients,
              coalesce((select json_agg(json_build_object('id', p.id, 'label', p.label,
                                                          'gramWeight', p.gram_weight::text,
                                                          'source', p.source, 'position', p.position)
                                        order by p.position)
                        from food_portion p where p.food_id = f.id), '[]'::json) as portions,
              (select json_build_object('servings', m.servings::text,
                                        'totalCookedGrams', m.total_cooked_grams::text,
                                        'ingredients',
                                        coalesce((select json_agg(json_build_object('id', i.id,
                                                                                    'ingredientFoodId', i.ingredient_food_id,
                                                                                    'grams', i.grams::text,
                                                                                    'position', i.position)
                                                                  order by i.position)
                                                  from recipe_ingredient i where i.recipe_food_id = f.id), '[]'::json))
               from recipe_meta m where m.food_id = f.id) as recipe
       from food f where f.owner_user_id = $1 order by f.name`,
      [userId],
    )
  ).rows;

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    userId,
    logEntries,
    waterEntries,
    waterPresets,
    goalProfiles,
    userSettings,
    customFoods,
    photoAnalyses,
    csv: {
      // Deleted entries stay in the JSON as tombstones; a spreadsheet should only show what the user still has.
      logEntries: toCsv(logEntries.filter((row) => row.deleted_at === null || row.deleted_at === undefined), [
        'local_date', 'meal_slot', 'food_name_snapshot', 'amount_value', 'amount_unit',
        'grams', 'grams_provenance', 'nutrients_per_100g', 'nutrients_absolute', 'note',
      ]),
    },
  };
}

export async function deleteAccount(
  sql: Sql,
  userId: string,
  tokenIssuedAt: number,
  options: { now?: number; images?: ImageStore } = {},
): Promise<void> {
  const ageSeconds = (options.now ?? Date.now()) / 1000 - tokenIssuedAt;
  if (ageSeconds > REAUTH_WINDOW_SECONDS) {
    throw new ApiError('unauthorized', 'sign in again before deleting your account');
  }

  // Images first (spec 2.8): once the rows are gone nothing points at them, so
  // a failure here must abort the whole deletion — the transaction rolls back
  // and the user can simply try again, rather than leaving photos orphaned.
  const { rows } = await sql.query<{ storage_path: string }>(
    'select storage_path from photo_analysis where user_id = $1 and storage_path is not null',
    [userId],
  );
  if (rows.length > 0) {
    if (options.images === undefined) throw new ApiError('upstream_unavailable', 'photo storage is not configured');
    await options.images.remove(rows.map((row) => row.storage_path));
  }

  // Custom foods cascade to their nutrients and portions; analyses to their items.
  await sql.query('delete from food where owner_user_id = $1', [userId]);
  for (const table of USER_DATA_TABLES) {
    await sql.query(`delete from ${table} where user_id = $1`, [userId]);
  }
}
