import { EQUIPMENT, PRIMARY_MUSCLES } from '@compound/contracts';

import { bundledCatalogue, withCustomExercises } from './catalogue.ts';
import { CustomExercise } from './customExercise.ts';

describe('bundled exercise catalogue', () => {
  it('browses every bundled exercise alphabetically without a server', () => {
    const results = bundledCatalogue.search({ query: '', muscle: 'All' });

    expect(results.length).toBeGreaterThan(800);
    expect(results).toHaveLength(bundledCatalogue.exercises.length);
    expect(results[0]?.name).toBe('3/4 Sit-Up');
    expect(new Set(results.map(({ id }) => id)).size).toBe(results.length);
  });

  it('searches names case-insensitively and trims surrounding spaces', () => {
    expect(
      bundledCatalogue
        .search({ query: '  iNcLiNe DuMbBeLl PrEsS  ', muscle: 'All' })
        .map(({ id }) => id),
    ).toEqual(['Incline_Dumbbell_Press']);
    expect(bundledCatalogue.search({ query: 'no such exercise at all', muscle: 'All' })).toEqual(
      [],
    );
  });

  it('combines the muscle filter with a name search', () => {
    const results = bundledCatalogue.search({ query: 'press', muscle: 'Chest' });

    expect(results.map(({ id }) => id)).toContain('Incline_Dumbbell_Press');
    expect(results.map(({ id }) => id)).not.toContain('Dumbbell_Shoulder_Press');
    expect(bundledCatalogue.search({ query: '', muscle: 'Core' }).map(({ id }) => id)).toContain(
      '3_4_Sit-Up',
    );
  });

  it('uses only muscles and equipment that a custom exercise can also have', () => {
    const { exercises } = bundledCatalogue;

    expect(new Set(exercises.flatMap((exercise) => exercise.primaryMuscles))).toEqual(
      new Set(PRIMARY_MUSCLES),
    );
    expect(new Set(exercises.flatMap((exercise) => exercise.equipment ?? []))).toEqual(
      new Set(EQUIPMENT),
    );
  });

  it('finds a name taken by another exercise, but not by the exercise itself', () => {
    const own = CustomExercise.parse({
      id: '01930000-0000-7000-8000-000000000011',
      name: 'Landmine twist',
      primaryMuscle: 'abdominals',
      equipment: 'barbell',
    });

    const catalogue = withCustomExercises([own]);

    expect(catalogue.hasOtherNamed({ id: own.id, name: ' LANDMINE twist ' })).toBe(false);
    expect(catalogue.hasOtherNamed({ id: 'another', name: ' LANDMINE twist ' })).toBe(true);
  });

  it('looks up the stable exercise id and handles an unknown link', () => {
    expect(bundledCatalogue.find('Incline_Dumbbell_Press')?.name).toBe('Incline Dumbbell Press');
    expect(bundledCatalogue.find('not-an-exercise')).toBeUndefined();
  });
});
