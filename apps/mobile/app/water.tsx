/** Water entries for the viewed day (today by default), with a custom amount and per-entry removal (F6). */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { dec, formatDayLabel, formatTimeOfDay, instantForLogging, isLocalDate, localDateOf, parseUserNumber } from '@nt/core';
import { WATER_ML_MAX, WATER_ML_MIN, water as waterRepo } from '@nt/db';
import { useDb, useDbQuery } from '@/db/provider';
import { successFeedback } from '@/hooks/useHaptics';
import { MIN_TOUCH_TARGET, spacing, useTheme } from '@/theme';
import { Card, Screen } from '@/components/Screen';
import { Text } from '@/components/Text';
import { Button } from '@/components/Button';
import { Toast } from '@/components/Toast';
import { NumberField } from '@/components/NumberField';

export { RouteErrorBoundary as ErrorBoundary } from '@/components/RouteErrorBoundary';

export default function WaterScreen() {
  const db = useDb();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ date?: string }>();
  const today = localDateOf();
  // A malformed date param falls back to today rather than stamping entries at an Invalid Date.
  const date = typeof params.date === 'string' && isLocalDate(params.date) ? params.date : today;
  const [custom, setCustom] = useState('300');
  const [removed, setRemoved] = useState<{ id: string; amountMl: number } | null>(null);

  const entries = useDbQuery((database) => waterRepo.waterForDate(database, date), [date]);
  const total = useDbQuery((database) => waterRepo.waterTotalMl(database, date), [date]);
  const parsed = parseUserNumber(custom);
  const amount = parsed === null ? 0 : dec(parsed).toNumber();
  const valid = Number.isInteger(amount) && amount >= WATER_ML_MIN && amount <= WATER_ML_MAX;

  return (
    <Screen>
      <Card style={{ gap: spacing.lg }}>
        <Text variant="title" numeric>
          {total} mL {date === today ? 'today' : `· ${formatDayLabel(date, today)}`}
        </Text>
        <NumberField label="Custom amount" value={custom} onChange={setCustom} suffix="mL" step={50} />
        {custom !== '' && !valid && (
          <Text variant="label" tone="danger" accessibilityRole="alert">
            Enter a whole number of mL from {WATER_ML_MIN} to {WATER_ML_MAX}.
          </Text>
        )}
        <Button
          label={`Add ${valid ? amount : 0} mL`}
          disabled={!valid}
          onPress={() => {
            waterRepo.addWater(db, amount, instantForLogging(date));
            successFeedback();
          }}
        />
      </Card>

      <Card style={{ gap: spacing.md }}>
        <Text variant="heading">Entries</Text>
        {entries.length === 0 && (
          <Text variant="label" tone="faint">
            No water logged yet.
          </Text>
        )}
        {entries.map((entry) => (
          <View
            key={entry.id}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm }}
          >
            <Text variant="label" numeric>
              {entry.amountMl} mL
            </Text>
            <Text variant="caption" tone="faint">
              {formatTimeOfDay(entry.loggedAt)}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${entry.amountMl} millilitres`}
              style={{ minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET, alignItems: 'flex-end', justifyContent: 'center' }}
              onPress={() => {
                waterRepo.deleteWater(db, entry.id);
                setRemoved({ id: entry.id, amountMl: entry.amountMl });
              }}
            >
              <Text variant="label" tone="accent">
                Remove
              </Text>
            </Pressable>
          </View>
        ))}
      </Card>

      <Toast
        message={removed === null ? null : `Removed ${removed.amountMl} mL`}
        actionLabel="Undo"
        onAction={() => {
          if (removed !== null) waterRepo.restoreWater(db, removed.id);
          setRemoved(null);
        }}
        onDismiss={() => setRemoved(null)}
      />
    </Screen>
  );
}
