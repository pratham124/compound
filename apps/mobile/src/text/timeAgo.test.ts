import { timeAgo } from './timeAgo.ts';

const NOW = Date.UTC(2026, 11, 28, 12);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

test.each([
  [0, '<1 min ago'],
  [59_999, '<1 min ago'],
  [MINUTE, '1 min ago'],
  [59 * MINUTE + 59_999, '59 min ago'],
  [HOUR, '1 h ago'],
  [24 * HOUR - 1, '23 h ago'],
  [24 * HOUR, '1 day ago'],
  [72 * HOUR, '3 days ago'],
])('%i ms ago reads "%s"', (elapsed, words) => {
  expect(timeAgo(NOW - elapsed, NOW)).toBe(words);
});

test("a time slightly ahead, when the server's clock is, reads as under a minute ago", () => {
  expect(timeAgo(NOW + 5_000, NOW)).toBe('<1 min ago');
});
