/** Device checks open in development and internal builds, never in one from TestFlight or the App Store. */
export function deviceChecksAllowed({
  dev,
  buildKind,
}: {
  dev: boolean;
  buildKind: string | undefined;
}) {
  return dev || buildKind === 'internal';
}
