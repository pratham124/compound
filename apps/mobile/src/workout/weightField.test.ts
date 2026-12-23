import { weightColumn, weightFieldSpoken } from './weightField.ts';

describe('the weight field', () => {
  it.each(['kg', 'lb'] as const)('on a body-only exercise means added weight, in %s', (unit) => {
    expect(weightColumn({ bodyOnly: true, unit })).toBe(`+ ${unit}`);
    expect(weightFieldSpoken({ bodyOnly: true, unit, setLabel: 'Set 2' })).toEqual({
      label: `Set 2 added weight in ${unit}`,
      hint: 'Optional; leave blank for bodyweight alone.',
    });
  });

  it.each(['kg', 'lb'] as const)('elsewhere is the plain weight, in %s', (unit) => {
    expect(weightColumn({ bodyOnly: false, unit })).toBe(unit);
    expect(weightFieldSpoken({ bodyOnly: false, unit, setLabel: 'Set 1' })).toEqual({
      label: `Set 1 weight in ${unit}`,
      hint: 'Optional; leave blank for bodyweight.',
    });
  });
});
