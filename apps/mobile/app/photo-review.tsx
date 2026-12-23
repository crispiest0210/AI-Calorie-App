/**
 * Photo review (spec 5.3). The model's words are shown small; the food the
 * user is actually logging is shown large. Nothing reaches the log until
 * Confirm, and Confirm stays disabled while anything is unresolved.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MEAL_SLOTS, formatEnergy, formatGrams, formatRange, instantForLogging, isLocalDate, type MealSlot } from '@nt/core';
import { entries as entriesRepo, foods as foodsRepo } from '@nt/db';
import { useUiStore } from '@/state/ui';
import { useDb, useDbQuery } from '@/db/provider';
import { useSession } from '@/auth/provider';
import { config } from '@/config';
import { spacing, radii, useTheme } from '@/theme';
import { successFeedback } from '@/hooks/useHaptics';
import { canConfirm, draftEnergy, needsResolving, toConfirmedEntries, toReviewItems, type ReviewItem, type ServerDraft } from '@/photo/draft';
import { Card, Screen } from '@/components/Screen';
import { Text } from '@/components/Text';
import { Button } from '@/components/Button';
import { NumberField } from '@/components/NumberField';
import { SourceBadge } from '@/components/SourceBadge';

export { RouteErrorBoundary as ErrorBoundary } from '@/components/RouteErrorBoundary';

const BAND_COPY = { likely: 'Likely', possible: 'Possible', unsure: 'Unsure' } as const;

export default function PhotoReviewScreen() {
  const db = useDb();
  const router = useRouter();
  const { colors } = useTheme();
  const { getAccessToken } = useSession();
  const params = useLocalSearchParams<{ analysisId: string; draft?: string; mealSlot?: string; date?: string }>();

  const serverDraft = useMemo<ServerDraft | null>(
    () => {
      if (params.draft === undefined) return null;
      try {
        return JSON.parse(params.draft) as ServerDraft;
      } catch {
        // A garbled route param reads the same as a missing one.
        return null;
      }
    },
    [params.draft],
  );

  const initial = useDbQuery(
    (database) => (serverDraft === null ? [] : toReviewItems(database, serverDraft)),
    [serverDraft],
  );
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  // What is typed in each amount field; the item itself only ever holds a
  // number, because the draft total is computed from it on every render.
  const [gramsText, setGramsText] = useState<Record<string, string>>({});
  const review = items ?? initial;
  const energy = draftEnergy(review);
  const ready = canConfirm(review);
  const confirming = useRef(false);

  const update = useCallback(
    (itemId: string, change: Partial<ReviewItem>) => {
      setItems((current) => (current ?? initial).map((item) => (item.itemId === itemId ? { ...item, ...change } : item)));
    },
    [initial],
  );

  const choose = useCallback(
    (itemId: string, foodId: string) => {
      update(itemId, { chosenFoodId: foodId, food: foodsRepo.foodDetail(db, foodId) });
    },
    [db, update],
  );

  // A food picked in the Log sheet comes back through the UI store.
  const photoPick = useUiStore((state) => state.photoPick);
  useEffect(() => {
    if (photoPick === null) return;
    choose(photoPick.itemId, photoPick.foodId);
    useUiStore.getState().setPhotoPick(null);
  }, [photoPick, choose]);

  const confirm = useCallback(async () => {
    // A second tap before the screen dismisses would log every entry twice.
    if (confirming.current) return;
    confirming.current = true;
    const at = typeof params.date !== 'string' || !isLocalDate(params.date) ? new Date() : instantForLogging(params.date);
    for (const entry of toConfirmedEntries(review)) {
      entriesRepo.logFood(db, {
        foodId: entry.foodId,
        foodName: entry.foodName,
        sourceReleaseId: entry.sourceReleaseId,
        mealSlot: MEAL_SLOTS.includes(params.mealSlot as MealSlot) ? (params.mealSlot as MealSlot) : 'lunch',
        amountValue: entry.grams,
        amountUnit: 'g',
        grams: entry.grams,
        gramsProvenance: entry.gramsProvenance,
        nutrientsPer100g: entry.nutrientsPer100g,
        at,
      });
    }
    successFeedback();

    // Tell the server the draft is done, which starts the retention clock.
    // Best effort: the entries are already logged, so a failure here must not strand the screen.
    try {
      const token = await getAccessToken();
      if (token !== null) {
        await fetch(`${config.apiBaseUrl}/v1/photo-analyses/${params.analysisId}/resolve`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'confirmed' }),
        });
      }
    } catch {
      // The server's retention sweep still cleans up an unresolved draft.
    }
    router.dismissAll();
  }, [db, getAccessToken, params.analysisId, params.date, params.mealSlot, review, router]);

  if (serverDraft === null) {
    return (
      <Screen>
        <Card>
          <Text tone="muted">This draft is no longer available. Take the photo again.</Text>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Card style={{ gap: spacing.sm }}>
        <Text variant="title" numeric>
          {energy.exact === null ? formatRange(energy.low, energy.high, 'energy_kcal') : `${formatEnergy(energy.exact)} cal`}
        </Text>
        <Text variant="caption" tone="muted">
          {energy.exact === null
            ? 'A range until every item is accepted. These calories come from the food you pick, not from the photo.'
            : 'Every item accepted.'}
        </Text>
        {serverDraft.notes !== null && (
          <Text variant="caption" tone="faint">
            {serverDraft.notes}
          </Text>
        )}
      </Card>

      {review.map((item) => {
        const unresolved = needsResolving(item);
        return (
          <Card key={item.itemId} style={{ gap: spacing.md, borderColor: unresolved ? colors.over : colors.border }}>
            <View style={{ gap: 2 }}>
              <Text variant="caption" tone="faint">
                the photo looks like “{item.label}”{item.preparation === null ? '' : `, ${item.preparation}`}
              </Text>
              <Text variant="heading">{item.food?.name ?? 'Choose a food'}</Text>
              <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
                <View
                  style={{
                    paddingHorizontal: spacing.sm,
                    paddingVertical: 2,
                    borderRadius: radii.pill,
                    backgroundColor: item.identification.band === 'unsure' ? colors.overSurface : colors.accentMuted,
                  }}
                >
                  <Text variant="caption" tone={item.identification.band === 'unsure' ? 'over' : 'muted'}>
                    {BAND_COPY[item.identification.band]}
                  </Text>
                </View>
                {item.food !== null && <SourceBadge tier={item.food.qualityTier} />}
                {item.occluded && (
                  <Text variant="caption" tone="faint">
                    partly hidden
                  </Text>
                )}
              </View>
            </View>

            {item.candidates.length > 0 && (
              <View style={{ gap: spacing.xs }}>
                <Text variant="label" tone="muted">
                  Which food is it?
                </Text>
                {item.candidates.map((candidate) => {
                  const selected = candidate.foodId === item.chosenFoodId;
                  return (
                    <Text
                      key={candidate.foodId}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      accessibilityLabel={candidate.name}
                      onPress={() => choose(item.itemId, candidate.foodId)}
                      variant="label"
                      tone={selected ? 'accent' : 'muted'}
                      style={{
                        paddingVertical: spacing.sm,
                        paddingHorizontal: spacing.md,
                        borderRadius: radii.md,
                        borderWidth: 1,
                        borderColor: selected ? colors.accent : colors.border,
                      }}
                    >
                      {selected ? '● ' : '○ '}
                      {candidate.name}
                    </Text>
                  );
                })}
              </View>
            )}

            <Button
              label={item.candidates.length === 0 ? 'Search for this food' : 'Something else'}
              variant="secondary"
              onPress={() => router.push({ pathname: '/log', params: { pickFor: 'photo', itemId: item.itemId } })}
            />

            <NumberField
              label={`Amount${item.gramsUntouched ? ' (estimated)' : ''}`}
              value={gramsText[item.itemId] ?? item.grams}
              onChange={(text, parsed) => {
                setGramsText((prev) => ({ ...prev, [item.itemId]: text }));
                update(item.itemId, { grams: parsed ?? '0', gramsUntouched: false });
              }}
              suffix="g"
              step={10}
            />
            {item.gramsUntouched && (
              <Text variant="caption" tone="faint" numeric>
                estimated {formatGrams(item.portionGrams.low)}–{formatGrams(item.portionGrams.high)} g
                {item.portionGrams.basis === null ? '' : ` · judged against ${item.portionGrams.basis}`}
              </Text>
            )}

            <Text
              accessibilityRole="button"
              accessibilityLabel={`Remove ${item.label}`}
              variant="label"
              tone="accent"
              onPress={() => setItems((current) => (current ?? initial).filter((entry) => entry.itemId !== item.itemId))}
            >
              Remove this item
            </Text>
          </Card>
        );
      })}

      <View style={{ padding: spacing.lg, gap: spacing.sm }}>
        <Button label="Confirm and log" disabled={!ready} onPress={() => void confirm()} />
        {!ready && (
          <Text variant="caption" tone="over">
            Pick a food for every item first. Nothing is logged until you do.
          </Text>
        )}
        <Text variant="caption" tone="faint">
          The photo is deleted from the server 24 hours after you confirm.
        </Text>
      </View>
    </Screen>
  );
}
