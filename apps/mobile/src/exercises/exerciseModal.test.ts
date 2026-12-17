import { ExerciseRouteParams, exerciseRouteOptions } from './exerciseModal.ts';

describe('exerciseRouteOptions', () => {
  it('presents as a modal without a back button only when opened from an active workout', () => {
    expect(exerciseRouteOptions('workout')).toEqual({
      presentation: 'modal',
      headerBackVisible: false,
    });
  });

  it('pushes normally with a minimal Back chevron from a routine day rather than saying Exercises', () => {
    expect(exerciseRouteOptions('routine-day')).toEqual({
      headerBackTitle: 'Back',
      headerBackButtonDisplayMode: 'minimal',
    });
  });

  it('keeps the Exercises back label when pushed from the exercise catalogue', () => {
    expect(exerciseRouteOptions(undefined)).toEqual({ headerBackTitle: 'Exercises' });
  });

  it('parses only workout and routine-day from route params', () => {
    expect(ExerciseRouteParams.safeParse({ from: 'workout' }).success).toBe(true);
    expect(ExerciseRouteParams.safeParse({ from: 'routine-day' }).success).toBe(true);
    expect(ExerciseRouteParams.safeParse({ from: 'new-routine' }).success).toBe(false);
    expect(ExerciseRouteParams.safeParse({}).success).toBe(false);
  });
});
