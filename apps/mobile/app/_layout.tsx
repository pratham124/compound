import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';

import { sessionLoadedOnce } from '../src/auth/sessionLoadedOnce.ts';
import { useSignedInSession } from '../src/auth/useSignedInSession.ts';
import { ChatButtonOverlay } from '../src/chatButton/ChatButtonOverlay.tsx';
import { deviceChecksAllowed } from '../src/deviceChecks/deviceChecksAllowed.ts';
import { CustomExercisesProvider } from '../src/exercises/CustomExercisesProvider.tsx';
import { customExerciseSyncKind } from '../src/exercises/customExerciseSyncKind.ts';
import { ExerciseRouteParams, exerciseRouteOptions } from '../src/exercises/exerciseModal.ts';
import { fonts, motion } from '../src/theme/tokens.ts';
import { useAppearance } from '../src/theme/useAppearance.ts';
import { RoutinesProvider } from '../src/routines/RoutinesProvider.tsx';
import { routineSyncKind } from '../src/routines/routineSyncKind.ts';
import { OutboxSync } from '../src/sync/OutboxSync.tsx';
import { getLocalDatabase } from '../src/localDatabase/getLocalDatabase.ts';
import { WorkoutProvider } from '../src/workout/WorkoutProvider.tsx';
import { workoutSyncKind } from '../src/workout/workoutSyncKind.ts';

SplashScreen.setOptions({ fade: true, duration: motion.splashFadeMs });

void SplashScreen.preventAutoHideAsync();

// Custom exercises first, so a fresh install has them before the workouts and routines that name them.
const SYNC_KINDS = [customExerciseSyncKind, workoutSyncKind, routineSyncKind];

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    [fonts.display]: require('../assets/fonts/Fraunces-Variable.ttf'),
  });

  const { session, isPending } = useSignedInSession();
  const reduceMotion = useReducedMotion();
  const { scheme, palette } = useAppearance();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;

  // The fade between sign-in and home shows the navigator's background mid-way; React Navigation's default is white.
  const theme = { ...base, colors: { ...base.colors, background: palette.bg } };

  const [sessionLoaded, setSessionLoaded] = useState(false);

  if (sessionLoadedOnce({ loadedBefore: sessionLoaded, isPending }) !== sessionLoaded) {
    setSessionLoaded(true);
  }

  const ready = (fontsLoaded || fontError !== null) && sessionLoaded;

  useEffect(() => {
    if (ready) {
      void SplashScreen.hideAsync();
    }
  }, [ready]);

  if (!ready) {
    return null;
  }

  return (
    <ThemeProvider value={theme}>
      <GestureHandlerRootView style={styles.root}>
        <OutboxSync kinds={SYNC_KINDS} openDatabase={getLocalDatabase}>
          <CustomExercisesProvider>
            <WorkoutProvider>
              <RoutinesProvider>
                <Stack
                  screenOptions={{
                    headerShown: false,
                    animation: reduceMotion ? 'fade' : 'default',
                  }}
                >
                  <Stack.Protected guard={session !== null}>
                    <Stack.Screen
                      name="(tabs)"
                      options={{ animation: 'fade', animationDuration: motion.screenFadeMs }}
                    />
                    <Stack.Screen name="train/add-exercise" options={{ presentation: 'modal' }} />
                    {/* Full screen rather than a sheet, because the exercise picker and exercise page open over it as sheets. */}
                    <Stack.Screen
                      name="train/edit-workout"
                      options={{ presentation: 'fullScreenModal' }}
                    />
                    <Stack.Screen
                      name="train/last-time"
                      options={{
                        presentation: 'formSheet',
                        sheetAllowedDetents: [0.5, 1],
                        sheetGrabberVisible: true,
                      }}
                    />
                    <Stack.Screen
                      name="train/workout-finished"
                      options={{ gestureEnabled: false }}
                    />
                    <Stack.Screen name="train/save-day" options={{ presentation: 'modal' }} />
                    <Stack.Screen name="train/new-routine" options={{ presentation: 'modal' }} />
                    <Stack.Screen
                      name="train/routine-exercise"
                      options={{ presentation: 'modal' }}
                    />
                    <Stack.Screen
                      name="train/routine"
                      options={{
                        // iOS 26 goes back on a swipe from anywhere, which a sideways drift while dragging a day would set off.
                        fullScreenGestureEnabled: false,
                        headerShown: true,
                        headerTitle: '',
                        headerBackTitle: 'Train',
                        headerTransparent: Platform.OS === 'ios',
                        headerStyle: {
                          backgroundColor: Platform.OS === 'ios' ? 'transparent' : palette.bg,
                        },
                        headerTintColor: palette.accent,
                      }}
                    />
                    <Stack.Screen
                      name="train/routine-day"
                      options={{
                        headerShown: true,
                        headerTitle: '',
                        headerTransparent: Platform.OS === 'ios',
                        headerStyle: {
                          backgroundColor: Platform.OS === 'ios' ? 'transparent' : palette.bg,
                        },
                        headerTintColor: palette.accent,
                      }}
                    />
                    <Stack.Screen
                      name="train/records/index"
                      options={{
                        headerShown: true,
                        headerTitle: '',
                        headerBackTitle: 'Train',
                        headerTransparent: Platform.OS === 'ios',
                        headerStyle: {
                          backgroundColor: Platform.OS === 'ios' ? 'transparent' : palette.bg,
                        },
                        headerTintColor: palette.accent,
                      }}
                    />
                    <Stack.Screen
                      name="train/records/[id]"
                      options={{
                        headerShown: true,
                        headerTitle: '',
                        headerBackTitle: 'Records',
                        headerTransparent: Platform.OS === 'ios',
                        headerStyle: {
                          backgroundColor: Platform.OS === 'ios' ? 'transparent' : palette.bg,
                        },
                        headerTintColor: palette.accent,
                      }}
                    />
                    <Stack.Screen
                      name="train/workouts"
                      options={{
                        // iOS 26 goes back on a swipe from anywhere, which would take the calendar's swipe to an earlier month. The edge still goes back.
                        fullScreenGestureEnabled: false,
                        headerShown: true,
                        headerTitle: '',
                        headerBackTitle: 'Train',
                        headerTransparent: Platform.OS === 'ios',
                        headerStyle: {
                          backgroundColor: Platform.OS === 'ios' ? 'transparent' : palette.bg,
                        },
                        headerTintColor: palette.accent,
                      }}
                    />
                    <Stack.Screen
                      name="exercises/index"
                      options={{
                        headerShown: true,
                        headerTitle: '',
                        headerBackTitle: 'Train',
                        headerTransparent: Platform.OS === 'ios',
                        headerStyle: {
                          backgroundColor: Platform.OS === 'ios' ? 'transparent' : palette.bg,
                        },
                        headerTintColor: palette.accent,
                      }}
                    />
                    <Stack.Screen
                      name="exercises/new"
                      options={{
                        headerShown: true,
                        headerTitle: '',
                        headerBackTitle: 'Exercises',
                        headerTransparent: Platform.OS === 'ios',
                        headerStyle: {
                          backgroundColor: Platform.OS === 'ios' ? 'transparent' : palette.bg,
                        },
                        headerTintColor: palette.accent,
                      }}
                    />
                    <Stack.Screen
                      name="exercises/[id]"
                      options={({ route }) => ({
                        headerShown: true,
                        headerTitle: '',
                        headerTransparent: Platform.OS === 'ios',
                        headerStyle: {
                          backgroundColor: Platform.OS === 'ios' ? 'transparent' : palette.bg,
                        },
                        headerTintColor: palette.accent,
                        ...exerciseRouteOptions(
                          ExerciseRouteParams.safeParse(route.params).data?.from,
                        ),
                      })}
                    />
                    <Stack.Screen
                      name="settings"
                      options={{
                        headerShown: true,
                        title: 'Settings',
                        // The screen draws its own display-font title, so the header keeps only the back control.
                        headerTitle: '',
                        headerBackTitle: 'Today',
                        headerTransparent: true,
                        headerTintColor: palette.accent,
                      }}
                    />
                    <Stack.Screen
                      name="settings/apple-health"
                      options={{
                        headerShown: true,
                        title: 'Apple Health',
                        headerTitle: '',
                        headerBackTitle: 'Settings',
                        headerTransparent: true,
                        headerTintColor: palette.accent,
                      }}
                    />
                    <Stack.Screen
                      name="quick-chat"
                      options={{
                        presentation: 'formSheet',
                        sheetAllowedDetents: [0.5, 1],
                        sheetGrabberVisible: true,
                      }}
                    />
                  </Stack.Protected>
                  <Stack.Protected guard={session === null}>
                    <Stack.Screen
                      name="sign-in"
                      options={{ animation: 'fade', animationDuration: motion.screenFadeMs }}
                    />
                    <Stack.Screen
                      name="email-code"
                      options={{
                        headerShown: true,
                        headerTransparent: true,
                        headerTitle: '',
                        headerBackButtonDisplayMode: 'minimal',
                      }}
                    />
                  </Stack.Protected>
                  <Stack.Protected guard={__DEV__}>
                    <Stack.Screen name="dev-fixtures" />
                  </Stack.Protected>
                  <Stack.Protected
                    guard={deviceChecksAllowed({
                      dev: __DEV__,
                      buildKind: process.env.EXPO_PUBLIC_BUILD_KIND,
                    })}
                  >
                    <Stack.Screen name="dev-device-checks" />
                  </Stack.Protected>
                </Stack>
                <ChatButtonOverlay />
              </RoutinesProvider>
            </WorkoutProvider>
          </CustomExercisesProvider>
        </OutboxSync>
      </GestureHandlerRootView>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
