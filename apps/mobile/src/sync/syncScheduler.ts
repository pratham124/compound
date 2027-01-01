/**
 * How a pass ended. `failed` is worth trying again soon. `waiting` is not, because something outside has to change first,
 * such as signing in or unlocking the phone. `blocked` is `waiting` that also drops the kicks which came during the pass,
 * for an engine where another pass now could only end the same way.
 */
export type PassResult = 'done' | 'failed' | 'waiting' | 'blocked';

/** Something that can tell a sync to try now, such as the phone coming back online. Returns its unsubscribe. */
export type WakeUp = (kick: () => void) => () => void;

export type SyncSchedulerOptions = {
  /** Syncs once. A throw counts as `failed`. */
  pass: () => Promise<PassResult>;
  wakeUps: readonly WakeUp[];
  /**
   * Asked when a retry comes due. A refused retry is dropped, so whatever makes this true again must also be a wake-up.
   */
  canRetry?: () => boolean;
  retryDelaysMs?: readonly number[] | undefined;
};

/** When a sync that retries only at some times may run. */
export type SyncTriggers = Required<Pick<SyncSchedulerOptions, 'wakeUps' | 'canRetry'>>;

const RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 300_000];

/**
 * Decides when one sync engine runs. One pass runs at a time; kicks during a pass run one more after it, so a change
 * queued mid-pass isn't left for the next wake-up, unless the pass was `blocked`. A failed pass retries with backoff. Each engine has its own, so one
 * engine's failures never delay another.
 */
export function createSyncScheduler({
  pass,
  wakeUps,
  canRetry = () => true,
  retryDelaysMs = RETRY_DELAYS_MS,
}: SyncSchedulerOptions) {
  let running: Promise<void> | null = null;
  let again = false;
  let stopped = false;
  let failures = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  function cancelRetry() {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function scheduleRetry() {
    const delay = retryDelaysMs[Math.min(failures, retryDelaysMs.length - 1)] ?? 0;

    failures += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;

      if (canRetry()) {
        start();
      }
    }, delay);
  }

  /**
   * Kept out of `run`, which must always wait here at least once. A `run` that finished before returning would clear
   * `running` before `start` sets it, and no pass would ever run again.
   */
  async function tryPass(): Promise<PassResult> {
    try {
      return await pass();
    } catch {
      return 'failed';
    }
  }

  async function run() {
    let result: PassResult;

    // A kick during a failed pass is news (the network came back), so it is tried now rather than after the backoff.
    do {
      again = false;
      result = await tryPass();
    } while (again && !stopped && result !== 'blocked');

    running = null;

    if (result === 'failed' && !stopped) {
      scheduleRetry();
    }
  }

  function start() {
    if (stopped) {
      return;
    }

    if (running !== null) {
      again = true;

      return;
    }

    cancelRetry();
    running = run();
  }

  /**
   * A wake-up from outside (back online, a finish, the app in front) starts over from the shortest retry delay. So does
   * the first failure after a success, because only a kick starts a pass after one.
   */
  function kick() {
    failures = 0;
    start();
  }

  const unsubscribes = wakeUps.map((wakeUp) => wakeUp(kick));

  return {
    kick,
    /** Resolves when the pass running now (if any) has finished. */
    settled: () => running ?? Promise.resolve(),
    /** Runs no more passes. One already running is the engine's to cut short. */
    stop() {
      stopped = true;
      cancelRetry();

      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }
    },
  };
}
