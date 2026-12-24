import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { uuidv7 } from '../../src/localDatabase/uuidv7.ts';
import { RoutineDayId } from '../../src/routines/routine.ts';
import { useRoutines, type DayDestination } from '../../src/routines/RoutinesProvider.tsx';
import { SaveDaySheet } from '../../src/routines/SaveDaySheet.tsx';
import { dayFromWorkout } from '../../src/workout/dayFromWorkout.ts';
import { useSavedWorkout } from '../../src/workout/useSavedWorkout.ts';

export default function SaveDayScreen() {
  const params = useLocalSearchParams<{ workout?: string; day?: string }>();
  const router = useRouter();
  const { state, reload, saveDay } = useRoutines();
  const { workout, failed: missing } = useSavedWorkout(params.workout);
  const dayId = RoutineDayId.safeParse(params.day);
  const [saving, setSaving] = useState<DayDestination | null>(null);
  const [failed, setFailed] = useState(false);
  const locked = useRef(false);
  const mounted = useRef(false);

  // Every way out (✕, swipe down, Android back) waits for a running save, so a refused one can still say so.
  const allowRemoval = usePreventRemove(saving !== null, () => {});

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  async function save(name: string, to: DayDestination) {
    if (locked.current || workout === null || !dayId.success) {
      return;
    }

    locked.current = true;
    setSaving(to);
    setFailed(false);

    const day = dayFromWorkout({ id: dayId.data, name, workout, newId: uuidv7 });
    const saved = await saveDay(day, to);

    if (!mounted.current) {
      return;
    }

    if (saved) {
      allowRemoval();
      router.back();
    } else {
      locked.current = false;
      setSaving(null);
      setFailed(true);
    }
  }

  function close() {
    if (!locked.current) {
      router.back();
    }
  }

  const saveNotice = failed ? 'Could not save the day. Try again.' : null;
  const notice = missing || !dayId.success ? 'Could not load this workout.' : saveNotice;

  return (
    <SaveDaySheet
      routines={state}
      ready={workout !== null && dayId.success}
      saving={saving}
      notice={notice}
      onSave={(name, to) => void save(name, to)}
      onStepChange={() => setFailed(false)}
      onRetryRoutines={reload}
      onClose={close}
    />
  );
}
