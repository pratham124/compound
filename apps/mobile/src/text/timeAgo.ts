import { plural } from './plural.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How long ago something happened, in the mockups' words: "8 min ago", "2 h ago". */
export function timeAgo(then: number, now: number): string {
  const elapsed = now - then;

  if (elapsed < MINUTE_MS) {
    return '<1 min ago';
  }

  if (elapsed < HOUR_MS) {
    return `${Math.floor(elapsed / MINUTE_MS)} min ago`;
  }

  return elapsed < DAY_MS
    ? `${Math.floor(elapsed / HOUR_MS)} h ago`
    : `${plural(Math.floor(elapsed / DAY_MS), 'day')} ago`;
}
