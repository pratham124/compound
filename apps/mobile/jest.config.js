module.exports = {
  preset: 'jest-expo',
  // <rootDir> inside a glob breaks on Windows paths with a dot folder (Jest keeps the `\` before `.`),
  // so anchor with roots instead, and fail rather than pass when nothing matches.
  roots: ['<rootDir>/src'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  passWithNoTests: false,
  // Jest's own default is one worker per thread, less one. With two threads to a core, as on a laptop or a GitHub runner,
  // that is slower and starves the router tests until their setup times out.
  maxWorkers: '50%',
  // better-auth ships ES modules only (some as .mjs), which Jest can't load until Babel compiles them.
  // The pattern is the preset's own, plus better-auth, what it pulls in, and the packages @sentry/react-native loads.
  transform: { '\\.mjs$': ['babel-jest', { presets: ['babel-preset-expo'] }] },
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/|native-base|standard-navigation|better-auth|@better-auth|@better-fetch|nanostores|better-call))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
  setupFiles: ['react-native-gesture-handler/jestSetup'],
  resolver: '<rootDir>/jest.resolver.js',
  // AsyncStorage's own in-memory stand-in, because the native module doesn't exist under Node, and a plain
  // react-native-sortables, because its drag needs the real Gesture Handler and Reanimated (see the stand-in).
  moduleNameMapper: {
    '^@react-native-async-storage/async-storage$':
      '@react-native-async-storage/async-storage/jest/async-storage-mock',
    '^react-native-sortables$': '<rootDir>/src/components/sortablesMock.tsx',
  },
};
