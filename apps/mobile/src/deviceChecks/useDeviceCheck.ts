import { useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Reads a finished check aloud, because VoiceOver and TalkBack stay on the button that started it. */
export function announce(result: string) {
  AccessibilityInfo.announceForAccessibilityWithOptions(result, { queue: true });
}

/** One check on the device checks screen: the line it shows and how to run it. Only the newest run's result shows. */
export function useDeviceCheck({
  name,
  notRun = 'not run',
  running,
  check,
}: {
  name: string;
  notRun?: string;
  running?: string;
  check: () => Promise<string>;
}) {
  const [result, setResult] = useState(notRun);

  const newestRun = useRef(0);

  async function run() {
    newestRun.current += 1;

    const thisRun = newestRun.current;

    if (running !== undefined) {
      setResult(running);
    }

    let finished: string;

    try {
      finished = await check();
    } catch (error) {
      finished = `failed: ${error instanceof Error ? error.message : 'unknown error'}`;
    }

    if (thisRun === newestRun.current) {
      setResult(finished);
      announce(`${name}: ${finished}`);
    }
  }

  return { line: `${name}: ${result}`, run };
}
