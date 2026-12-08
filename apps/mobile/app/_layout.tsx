import '@/polyfills';

import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { DatabaseProvider } from '@/db/provider';
import { ErrorPanel } from '@/components/RouteErrorBoundary';
import { SessionProvider } from '@/auth/provider';
import { SyncProvider } from '@/sync/provider';
import { useTheme } from '@/theme';

export { RouteErrorBoundary as ErrorBoundary } from '@/components/RouteErrorBoundary';

// The splash calls reject when the native splash is already gone (fast refresh,
// a restored activity); that must not surface as an unhandled rejection.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

function DatabaseError({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <ErrorPanel
      title="Your log could not be opened"
      body="The app could not open its database on this device. Nothing has been deleted. Try again, and if it keeps happening, restart the app."
      error={error}
      onRetry={retry}
    />
  );
}

function Loading() {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.background,
      }}
    >
      <ActivityIndicator color={colors.accent} />
    </View>
  );
}

export default function RootLayout() {
  const { colors, isDark } = useTheme();

  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => undefined);
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <DatabaseProvider fallback={<Loading />} errorFallback={(error, retry) => <DatabaseError error={error} retry={retry} />}>
          <SessionProvider>
            <SyncProvider>
              <StatusBar style={isDark ? 'light' : 'dark'} />
              <Stack
                screenOptions={{
                  headerStyle: { backgroundColor: colors.background },
                  headerTintColor: colors.text,
                  headerShadowVisible: false,
                  contentStyle: { backgroundColor: colors.background },
                }}
              >
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen name="log" options={{ presentation: 'modal', title: 'Log' }} />
                <Stack.Screen name="amount" options={{ presentation: 'modal', title: 'Amount' }} />
                <Stack.Screen name="quick-add" options={{ presentation: 'modal', title: 'Quick add' }} />
                <Stack.Screen name="custom-food" options={{ presentation: 'modal', title: 'New food' }} />
                <Stack.Screen name="water" options={{ presentation: 'modal', title: 'Water' }} />
                <Stack.Screen name="goals" options={{ title: 'Goals' }} />
                <Stack.Screen name="entry/[id]" options={{ title: 'Entry' }} />
                <Stack.Screen name="day/[date]" options={{ title: 'Day' }} />
                <Stack.Screen name="sign-in" options={{ presentation: 'modal', title: 'Sign in' }} />
                <Stack.Screen name="scan" options={{ presentation: 'modal', title: 'Scan a barcode' }} />
            <Stack.Screen name="recipes" options={{ title: 'Recipes' }} />
            <Stack.Screen name="recipe/[id]" options={{ title: 'Recipe' }} />
            <Stack.Screen name="provenance" options={{ presentation: 'modal', title: 'Where this comes from' }} />
            <Stack.Screen name="photo" options={{ presentation: 'modal', title: 'Photo' }} />
            <Stack.Screen name="photo-review" options={{ title: 'Review' }} />
              </Stack>
            </SyncProvider>
          </SessionProvider>
        </DatabaseProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
