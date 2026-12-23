/**
 * Custom food from a nutrition label (F7). Values are typed per serving or per
 * 100 g and converted here; the food is tagged "You" so its tier is always
 * visible next to USDA data.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { NUTRIENT_DEFS, customFoodFromLabel, isPositive, parseUserNumber, type LabelBasis, type NutrientMap } from '@nt/core';
import { foods as foodsRepo } from '@nt/db';
import { useDb, useDbQuery } from '@/db/provider';
import { spacing } from '@/theme';
import { successFeedback } from '@/hooks/useHaptics';
import { Card, Screen } from '@/components/Screen';
import { Text } from '@/components/Text';
import { Button } from '@/components/Button';
import { NumberField } from '@/components/NumberField';
import { SegmentedControl } from '@/components/SegmentedControl';
import { LabelledTextInput } from '@/components/LabelledTextInput';

export { RouteErrorBoundary as ErrorBoundary } from '@/components/RouteErrorBoundary';

const FIELDS = ['energy_kcal', 'protein_g', 'carb_g', 'fat_g', 'fiber_g', 'sodium_mg'] as const;

export default function CustomFoodScreen() {
  const db = useDb();
  const router = useRouter();
  const params = useLocalSearchParams<{ mealSlot?: string; date?: string }>();

  // A custom food is attributed to the person who typed it, not to USDA.
  const releaseId = useDbQuery((database) => foodsRepo.activeSourceRelease(database, 'user'), []);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [basis, setBasis] = useState<LabelBasis>('per_serving');
  const [servingGrams, setServingGrams] = useState('');
  const [servingLabel, setServingLabel] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  // The save error described the old values, so any edit clears it.
  const edit =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      setError(null);
      set(value);
    };

  const parsed = Object.fromEntries(FIELDS.map((code) => [code, parseUserNumber(values[code] ?? '')])) as Record<(typeof FIELDS)[number], string | null>;
  // Half-typed text (".") is neither a value nor blank, so it blocks saving rather than being dropped.
  const halfTyped = FIELDS.some((code) => parsed[code] === null && (values[code] ?? '').trim() !== '');
  const serving = parseUserNumber(servingGrams);
  const canSave =
    name.trim() !== '' &&
    parsed.energy_kcal !== null &&
    !halfTyped &&
    (basis === 'per_100g' || (serving !== null && isPositive(serving)));
  // Say why Save is disabled once the user has typed something that cannot be saved.
  const hint = halfTyped
    ? 'One of the amounts is not a number yet.'
    : basis === 'per_serving' && servingGrams.trim() !== '' && (serving === null || !isPositive(serving))
      ? 'Serving weight must be greater than zero.'
      : name.trim() === '' && parsed.energy_kcal !== null
        ? 'Add a name for this food.'
        : name.trim() !== '' && parsed.energy_kcal === null
          ? 'Energy is needed.'
          : null;

  const save = () => {
    if (!canSave) return;
    const typed: NutrientMap = {};
    for (const code of FIELDS) {
      const value = parsed[code];
      if (value !== null) typed[code] = value;
    }

    try {
      const { food, quarantineReasons } = customFoodFromLabel({
        name,
        brand,
        basis,
        servingGrams: basis === 'per_serving' ? serving : null,
        servingLabel,
        values: typed,
      });
      if (quarantineReasons.length > 0) {
        // Mirrors the import-time check (2.6.8): a typo like 9000 kcal per
        // 100 g is almost certainly a slip, so ask rather than store it.
        setError(`Check those numbers — ${quarantineReasons[0]}.`);
        return;
      }
      if (releaseId === null) {
        setError('The food catalog is still loading. Try again in a moment.');
        return;
      }
      const id = foodsRepo.createCustomFood(db, food, { sourceReleaseId: releaseId, synced: true });
      successFeedback();
      router.replace({ pathname: '/amount', params: { foodId: id, mealSlot: params.mealSlot, date: params.date } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That food could not be saved.');
    }
  };

  return (
    <Screen>
      <Card style={{ gap: spacing.lg }}>
        <LabelledTextInput label="Name" value={name} onChangeText={edit(setName)} placeholder="Oat granola" autoFocus />
        <LabelledTextInput label="Brand (optional)" value={brand} onChangeText={edit(setBrand)} placeholder="Acme" />
        <SegmentedControl
          label="Label values are"
          options={[
            { value: 'per_serving', label: 'Per serving' },
            { value: 'per_100g', label: 'Per 100 g' },
          ]}
          value={basis}
          onChange={edit(setBasis)}
        />
        {basis === 'per_serving' && (
          <>
            <NumberField label="Serving weight" value={servingGrams} onChange={edit(setServingGrams)} suffix="g" step={5} />
            <LabelledTextInput label="Serving name (optional)" value={servingLabel} onChangeText={edit(setServingLabel)} placeholder="1 bar" />
          </>
        )}
      </Card>

      <Card style={{ gap: spacing.lg }}>
        <Text variant="heading">Nutrition</Text>
        {FIELDS.map((code) => (
          <NumberField
            key={code}
            label={`${NUTRIENT_DEFS[code].displayName}${code === 'energy_kcal' ? '' : ' (optional)'}`}
            value={values[code] ?? ''}
            onChange={edit((next: string) => setValues((prev) => ({ ...prev, [code]: next })))}
            suffix={NUTRIENT_DEFS[code].unit}
            step={code === 'energy_kcal' ? 10 : code === 'sodium_mg' ? 50 : 1}
          />
        ))}
        {hint !== null && (
          <Text variant="label" tone="danger" accessibilityRole="alert">
            {hint}
          </Text>
        )}
        {error !== null && (
          <Text variant="label" tone="over" accessibilityRole="alert">
            {error}
          </Text>
        )}
      </Card>

      <View style={{ padding: spacing.lg }}>
        <Button label="Save and log" onPress={save} disabled={!canSave} />
      </View>
    </Screen>
  );
}
