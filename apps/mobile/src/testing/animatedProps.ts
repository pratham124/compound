import { screen } from '@testing-library/react-native';

/**
 * What Reanimated is drawing an SVG element with right now. react-native-svg drops the animated props Reanimated exposes
 * to tests, so they're read from the component above it.
 */
export function drawnProps(testID: string) {
  let fiber = screen.getByTestId(testID, { includeHiddenElements: true }).unstable_fiber;

  while (fiber !== null && fiber.memoizedProps?.jestAnimatedProps === undefined) {
    fiber = fiber.return;
  }

  return fiber?.memoizedProps.jestAnimatedProps.value;
}
