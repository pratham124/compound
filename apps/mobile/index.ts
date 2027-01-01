// First, so an error while the screens load is reported.
import './src/crashReporting/start.ts';

// Before the screens, because iOS also launches the app in the background, with nothing on screen, to hand over new health data.
import './src/health/start.ts';

import 'expo-router/entry';
