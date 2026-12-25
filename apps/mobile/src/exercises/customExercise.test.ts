import { typedName } from './customExercise.ts';

it('turns pasted line breaks and tabs into spaces, so the name can be saved', () => {
  expect(typedName('Landmine\ntwist\thold\r\nslow')).toBe('Landmine twist hold  slow');
});
