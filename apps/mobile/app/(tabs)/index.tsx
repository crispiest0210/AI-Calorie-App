import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { localDateOf } from '@nt/core';
import { DayView } from '@/components/DayView';
import { useUiStore, mealSlotForTime } from '@/state/ui';

export { RouteErrorBoundary as ErrorBoundary } from '@/components/RouteErrorBoundary';

export default function TodayScreen() {
  const selectedDate = useUiStore((s) => s.selectedDate);
  const setSelectedDate = useUiStore((s) => s.setSelectedDate);
  const setPendingMealSlot = useUiStore((s) => s.setPendingMealSlot);

  // The calendar day this screen last saw as "today". A viewer sitting on that
  // day when midnight passes moves on with it; one browsing a past day stays.
  const lastToday = useRef(localDateOf());

  // Move on to the new day if midnight passed (or the date is in the future).
  // Reads the store directly so the AppState listener never sees a stale date.
  const advanceIfNewDay = useCallback(() => {
    const today = localDateOf();
    const current = useUiStore.getState().selectedDate;
    if (current > today || (current === lastToday.current && today !== lastToday.current)) {
      setSelectedDate(today);
    }
    lastToday.current = today;
  }, [setSelectedDate]);

  // Coming back after midnight should land on the new day, not yesterday.
  // useFocusEffect re-subscribes on every identity change, so the callback is
  // memoised rather than rebuilt each render.
  useFocusEffect(advanceIfNewDay);

  // The app can sit in the background across midnight without a tab focus.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') advanceIfNewDay();
    });
    return () => subscription.remove();
  }, [advanceIfNewDay]);

  useEffect(() => {
    setPendingMealSlot(mealSlotForTime());
  }, [setPendingMealSlot]);

  return <DayView date={selectedDate} showDateNav />;
}
