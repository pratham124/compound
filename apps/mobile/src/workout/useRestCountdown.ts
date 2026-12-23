import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { restLeft, type Rest } from './rest.ts';
import { useLatest } from './useLatest.ts';

type OnOver = (ended: { appOpen: boolean }) => void;

/** Milliseconds left, updated as each second passes. */
export function useRestCountdown(rest: Rest, onOver: OnOver): number {
  const [now, setNow] = useState(Date.now);
  const latestOnOver = useLatest(onOver);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    const tick = (appOpen: boolean) => {
      clearTimeout(timer);
      const current = Date.now();
      const left = restLeft(rest, current);

      if (left <= 0) {
        latestOnOver.current({ appOpen });

        return;
      }

      setNow(current);
      timer = setTimeout(tickOnTime, left % 1000 || 1000);
    };

    const tickOnTime = () => tick(AppState.currentState === 'active');

    tickOnTime();

    // iOS pauses JS timers in the background, so without this the time would be wrong for up to a second after the app
    // is back. A rest found over here ended while it was away.
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        tick(false);
      }
    });

    return () => {
      clearTimeout(timer);
      foreground.remove();
    };
  }, [rest, latestOnOver]);

  return restLeft(rest, now);
}
