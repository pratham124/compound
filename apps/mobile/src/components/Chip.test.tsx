import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { Chip } from './Chip.tsx';

afterEach(() => {
  jest.restoreAllMocks();
});

it.each([
  ['ticks once when it is picked', false, 1],
  ['stays silent when it is already picked', true, 0],
])('%s, and passes the tap on', async (_, selected, ticks) => {
  const tick = jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue();
  const impact = jest.spyOn(Haptics, 'impactAsync').mockResolvedValue();
  const press = jest.fn();

  await render(<Chip label="Chest" selected={selected} onPress={press} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Chest' }));

  expect(tick).toHaveBeenCalledTimes(ticks);
  expect(impact).not.toHaveBeenCalled();
  expect(press).toHaveBeenCalledTimes(1);
});
