import { createSyncScheduler, type PassResult } from './syncScheduler.ts';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

/** When each pass began, in ms since the test did. */
const passes: number[] = [];

let result: PassResult;
let wake: () => void;
let scheduler: ReturnType<typeof createSyncScheduler>;

beforeEach(() => {
  jest.useFakeTimers({ now: 0 });
  passes.length = 0;
  result = 'failed';

  scheduler = createSyncScheduler({
    pass: async () => {
      passes.push(Date.now());

      return result;
    },
    wakeUps: [
      (kick) => {
        wake = kick;

        return () => {};
      },
    ],
  });
});

afterEach(() => {
  scheduler.stop();
  jest.useRealTimers();
});

it('retries a failing pass after 5 s, 15 s, 1 min, then every 5 min, and stops once one works', async () => {
  scheduler.kick();
  await jest.advanceTimersByTimeAsync(6 * MINUTE + 20 * SECOND);
  result = 'done';
  await jest.advanceTimersByTimeAsync(5 * MINUTE);

  const untilItWorked = [0, 5, 20, 80, 380, 680].map((seconds) => seconds * SECOND);

  expect(passes).toEqual(untilItWorked);

  await jest.advanceTimersByTimeAsync(60 * MINUTE);
  expect(passes).toEqual(untilItWorked);
});

it('goes back to the shortest delay when a retry works and a later pass fails', async () => {
  scheduler.kick();
  await jest.advanceTimersByTimeAsync(5 * SECOND);
  result = 'done';
  await jest.advanceTimersByTimeAsync(15 * SECOND);
  passes.length = 0;

  result = 'failed';
  scheduler.kick();
  await jest.advanceTimersByTimeAsync(5 * SECOND);

  expect(passes).toEqual([20 * SECOND, 25 * SECOND]);
});

it('a wake-up during the backoff runs a pass at once, in place of the retry that was waiting', async () => {
  scheduler.kick();
  await jest.advanceTimersByTimeAsync(2 * SECOND);
  result = 'done';
  wake();
  await jest.advanceTimersByTimeAsync(MINUTE);

  expect(passes).toEqual([0, 2 * SECOND]);
});

it.each<PassResult>(['done', 'failed', 'waiting'])(
  'however many triggers arrive during a pass that ends %s, one more pass follows it',
  async (ending) => {
    result = ending;
    scheduler.kick();
    scheduler.kick();
    wake();
    wake();
    await scheduler.settled();

    expect(passes).toHaveLength(2);
  },
);

it('a pass that throws before it returns a promise is retried, and later kicks still run', async () => {
  scheduler = createSyncScheduler({
    pass: () => {
      passes.push(Date.now());

      if (passes.length <= 2) {
        throw new Error('thrown before any promise');
      }

      return Promise.resolve('done');
    },
    wakeUps: [],
  });

  scheduler.kick();
  await jest.advanceTimersByTimeAsync(6 * SECOND);
  scheduler.kick();
  await jest.advanceTimersByTimeAsync(MINUTE);

  expect(passes).toEqual([0, 5 * SECOND, 6 * SECOND]);
});

it('stopping cancels the retry that was waiting, and ignores later kicks', async () => {
  scheduler.kick();
  await jest.advanceTimersByTimeAsync(SECOND);
  scheduler.stop();

  const timersLeft = jest.getTimerCount();

  scheduler.kick();
  await scheduler.settled();

  expect(timersLeft).toBe(0);
  expect(passes).toEqual([0]);
});

it('a pass that fails after stopping schedules no retry', async () => {
  scheduler.kick();
  scheduler.stop();
  await scheduler.settled();

  expect(jest.getTimerCount()).toBe(0);
});
