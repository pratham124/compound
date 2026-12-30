// Only HealthKit uses Nitro, and HealthKit has no Android code, so Android skips Nitro's C++ build.
module.exports = {
  dependencies: { 'react-native-nitro-modules': { platforms: { android: null } } },
};
