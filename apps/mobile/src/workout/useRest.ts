import { useCallback, useState } from 'react';

import { adjustRest, REST_MS, type Rest } from './rest.ts';

/** The rest running in the logger, or null. */
export function useRest() {
  const [rest, setRest] = useState<Rest | null>(null);

  const start = useCallback(() => setRest({ startedAt: Date.now(), durationMs: REST_MS }), []);
  const end = useCallback(() => setRest(null), []);

  const adjust = useCallback(
    (byMs: number) =>
      setRest((current) => (current === null ? null : adjustRest(current, byMs, Date.now()))),
    [],
  );

  return { rest, start, end, adjust };
}
