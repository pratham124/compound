import { fakeAppleHealth } from './fakeAppleHealth.ts';
import { createHealthSource } from './healthSource.ts';

const SLEEP = 'HKCategoryTypeIdentifierSleepAnalysis';
const START = Date.UTC(2026, 11, 28, 1);
const MIDNIGHT = Date.UTC(2026, 11, 28);
const MINUTE = 60_000;

test("Apple's sleep values become stages, and one Apple adds later is skipped", async () => {
  const health = fakeAppleHealth();

  // Apple's HKCategoryValueSleepAnalysis: in bed, asleep (no stage), awake, core, deep, REM; 6 doesn't exist yet.
  for (const value of [0, 1, 2, 3, 4, 5, 6]) {
    health.add(SLEEP, { start: START, end: START + 1000, value });
  }

  const page = await createHealthSource(health.library).readSleep({
    anchor: null,
    from: 0,
    limit: 100,
  });

  expect(page.read.samples.map(({ stage }) => stage)).toEqual([
    'in_bed',
    'asleep',
    'awake',
    'core',
    'deep',
    'rem',
  ]);
});

test("a sample keeps its times and its source's bundle id, and leaves the source's name behind", async () => {
  const health = fakeAppleHealth();
  const id = health.add(SLEEP, { start: START, end: START + 1000, source: 'com.example.ring' });

  const page = await createHealthSource(health.library).readSleep({
    anchor: null,
    from: 0,
    limit: 100,
  });

  expect(page.read.samples).toEqual([
    { id, start: START, end: START + 1000, source: 'com.example.ring', stage: 'asleep' },
  ]);
});

test('reading steps from a midnight leaves out the day before it', async () => {
  const health = fakeAppleHealth();

  health.walk(MIDNIGHT - MINUTE, 999);
  health.walk(MIDNIGHT, 10);

  expect((await createHealthSource(health.library).readSteps(MIDNIGHT)).days).toEqual([
    { utcDay: '2026-12-28', hours: { '0': 10 } },
  ]);
});

test('a new step sample names each UTC day it covers, and not one that starts as it ends', async () => {
  const health = fakeAppleHealth();

  health.walk(MIDNIGHT - 5 * MINUTE, 100, MIDNIGHT + 5 * MINUTE);
  health.walk(MIDNIGHT - 5 * MINUTE, 100, MIDNIGHT);

  const { added } = await createHealthSource(health.library).readStepChanges({
    anchor: null,
    from: 0,
    limit: 100,
  });

  expect(added).toMatchObject([
    { firstDay: '2026-12-27', lastDay: '2026-12-28' },
    { firstDay: '2026-12-27', lastDay: '2026-12-27' },
  ]);
});

test('a step sample that began before the days being read names only the days among them', async () => {
  const health = fakeAppleHealth();

  health.walk(MIDNIGHT - 5 * MINUTE, 100, MIDNIGHT + 5 * MINUTE);
  health.walk(MIDNIGHT - 5 * MINUTE, 100, MIDNIGHT);

  const { added } = await createHealthSource(health.library).readStepChanges({
    anchor: null,
    from: MIDNIGHT,
    limit: 100,
  });

  expect(added).toMatchObject([{ firstDay: '2026-12-28', lastDay: '2026-12-28' }]);
});
