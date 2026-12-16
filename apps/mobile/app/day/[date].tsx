import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { formatDayLabel, isLocalDate, localDateOf } from '@nt/core';
import { DayView } from '@/components/DayView';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { spacing, useTheme } from '@/theme';

export { RouteErrorBoundary as ErrorBoundary } from '@/components/RouteErrorBoundary';

/** A past day, editable, in the same layout as Today (spec 5.2). */
export default function PastDayScreen() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const today = localDateOf();
  if (typeof date !== 'string' || !isLocalDate(date)) {
    // Showing today under a bad link would let someone log into the wrong day.
    return (
      <View style={{ flex: 1, justifyContent: 'center', gap: spacing.md, padding: spacing.lg, backgroundColor: colors.background }}>
        <Stack.Screen options={{ title: 'Day' }} />
        <Text variant="heading">That date isn't valid</Text>
        <Text tone="muted">Open a day from History, or go back to Today.</Text>
        <Button label="Go to Today" onPress={() => router.replace('/')} />
      </View>
    );
  }
  return (
    <>
      <Stack.Screen options={{ title: formatDayLabel(date, today) }} />
      <DayView date={date} showDateNav={false} />
    </>
  );
}
