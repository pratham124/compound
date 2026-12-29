import * as Haptics from 'expo-haptics';
import { useIsFocused, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert } from 'react-native';

import { EditWorkout, type EditRefusal } from '../../src/workout/EditWorkout.tsx';
import { MissingWorkout } from '../../src/workout/MissingWorkout.tsx';
import { usePastWorkoutDraft } from '../../src/workout/PastWorkoutDraftProvider.tsx';
import { firstIncompleteSet } from '../../src/workout/pastWorkoutEdit.ts';
import { useSavedWorkout } from '../../src/workout/useSavedWorkout.ts';
import type { Workout } from '../../src/workout/workout.ts';
import { useWorkouts } from '../../src/workout/WorkoutProvider.tsx';

export default function EditWorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const isFocused = useIsFocused();
  const { state, savePast, deletePast } = useWorkouts();
  const { workout: saved, failed } = useSavedWorkout(id);
  const { draft, dirty, focus, open, edit, remove, clearFocus, close } = usePastWorkoutDraft();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<EditRefusal | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const mounted = useRef(false);

  const losesEdits = dirty && refusal !== 'gone';

  // Every way out (✕, Android back) is a removal of this screen, so one guard asks before edits are lost.
  const allowRemoval = usePreventRemove(losesEdits && !discarding, ({ repeat }) => {
    if (busy) {
      return;
    }

    Alert.alert('Discard changes?', undefined, [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          setDiscarding(true);
          repeat();
        },
      },
    ]);
  });

  useEffect(() => {
    if (saved !== null) {
      open(saved);
    }
  }, [saved, open]);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      close();
    };
  }, [close]);

  const fixed = refusal === 'incomplete' && draft !== null && firstIncompleteSet(draft) === null;

  // Forgotten once fixed, or clearing any field to retype it would bring the message straight back.
  useEffect(() => {
    if (fixed) {
      setRefusal(null);
    }
  }, [fixed]);

  if (draft === null || state.kind !== 'ready') {
    return <MissingWorkout loading={!failed} onClose={() => router.back()} />;
  }

  function refuse(reason: EditRefusal) {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setRefusal(reason);
    setBusy(false);
  }

  function leave() {
    allowRemoval();
    router.back();
  }

  async function save(edited: Workout) {
    if (firstIncompleteSet(edited) !== null) {
      refuse('incomplete');

      return;
    }

    setBusy(true);
    const result = await savePast(edited);

    if (!mounted.current) {
      return;
    }

    if (result === 'saved') {
      leave();
    } else {
      refuse(result);
    }
  }

  async function deleteWorkout(workout: Workout) {
    setBusy(true);
    const deleted = await deletePast(workout.id);

    if (!mounted.current) {
      return;
    }

    if (deleted) {
      AccessibilityInfo.announceForAccessibility('Workout deleted');
      leave();
    } else {
      refuse('not-deleted');
    }
  }

  return (
    <EditWorkout
      workout={draft}
      unit={state.unit}
      dirty={dirty}
      busy={busy}
      refusal={refusal}
      onEdit={edit}
      onRemove={remove}
      onAddExercise={() =>
        router.push({ pathname: '/train/add-exercise', params: { to: 'past-workout' } })
      }
      // Only jump to a card once the Add exercise sheet has closed.
      focus={isFocused ? focus : null}
      onFocusHandled={clearFocus}
      onSave={() => void save(draft)}
      onDelete={() => void deleteWorkout(draft)}
      onClose={() => router.back()}
    />
  );
}
