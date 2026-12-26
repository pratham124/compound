import { render, screen } from '@testing-library/react-native';

import { colors } from '../theme/tokens.ts';
import { LinkRow } from './LinkRow.tsx';

it.each([
  { state: 'usable', props: {}, color: colors.light.label },
  { state: 'disabled', props: { disabled: true }, color: colors.light.secondary },
  { state: 'busy', props: { busy: true }, color: colors.light.secondary },
])('draws its value in the same strength as its title when $state', async ({ props, color }) => {
  await render(
    <LinkRow
      title="Friday"
      value="48 mins"
      accessibilityLabel="Friday, 48 mins"
      onPress={() => {}}
      {...props}
    />,
  );

  expect(screen.getByText('48 mins')).toHaveStyle({ color });
  expect(screen.getByText('Friday')).toHaveStyle({ color });
});
