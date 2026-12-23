import { plural } from '../text/plural.ts';

export const REST_MS = 120_000;
export const REST_STEP_MS = 15_000;

/** From here to the end, the clock and the sand turn warm. */
export const REST_LOW_MS = 10_000;

/** A rest between sets. It holds when it started rather than a count, so it stays right while the app isn't running. */
export type Rest = { startedAt: number; durationMs: number };

/** Never more than the whole rest: a rest that has just restarted is first drawn with the previous second's time. */
export function restLeft(rest: Rest, now: number): number {
  return Math.max(0, Math.min(rest.durationMs, rest.startedAt + rest.durationMs - now));
}

/** The same rest, longer or shorter, or null when that leaves nothing of it. */
export function adjustRest(rest: Rest, byMs: number, now: number): Rest | null {
  const adjusted = { ...rest, durationMs: rest.durationMs + byMs };

  return restLeft(adjusted, now) <= 0 ? null : adjusted;
}

const wholeSeconds = (ms: number) => Math.ceil(ms / 1000);

/** `1:24` */
export function restClock(ms: number): string {
  const seconds = wholeSeconds(ms);

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** `1 minute 24 seconds` */
export function restSpoken(ms: number): string {
  const seconds = wholeSeconds(ms);
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;

  if (minutes === 0) {
    return plural(remainder, 'second');
  }

  return remainder === 0
    ? plural(minutes, 'minute')
    : `${plural(minutes, 'minute')} ${plural(remainder, 'second')}`;
}
