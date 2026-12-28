import { render, screen } from '@testing-library/react-native';
import { processColor } from 'react-native';

import { colors } from '../theme/tokens.ts';
import { Mochi } from './Mochi.tsx';

const hidden = { includeHiddenElements: true };

const bodyColours = () => {
  const { fill, stroke } = screen.getByTestId('mochi-body', hidden).props;

  return [fill.payload, stroke.payload];
};

it.each([
  { scheme: 'light', body: '#FFFFFF', outline: '#276F5D', face: '#1E2B27' },
  { scheme: 'dark', body: '#F5EFEA', outline: '#8FD3BD', face: '#191614' },
] as const)(
  'is cream and sage with its eyes happily shut when calm ($scheme)',
  async ({ scheme, body, outline, face }) => {
    await render(<Mochi variant="calm" palette={colors[scheme]} width={48} height={38} />);

    expect(bodyColours()).toEqual([processColor(body), processColor(outline)]);
    expect(screen.getByTestId('mochi-happy-eyes', hidden).props['stroke'].payload).toBe(
      processColor(face),
    );
  },
);

it('stays pink with open eyes everywhere else', async () => {
  await render(<Mochi palette={colors.light} width={48} height={38} blinking={false} />);

  expect(bodyColours()).toEqual([processColor('#FAD4DC'), processColor('#E09AAB')]);
  expect(screen.queryByTestId('mochi-happy-eyes', hidden)).toBeNull();
});
