import { restLeft } from './rest.ts';

it('is over, not below zero, for a rest cut to less than nothing', () => {
  expect(restLeft({ startedAt: 1000, durationMs: -5000 }, 1000)).toBe(0);
});
