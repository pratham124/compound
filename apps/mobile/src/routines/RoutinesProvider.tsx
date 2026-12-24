import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { useSignedInSession } from '../auth/useSignedInSession.ts';
import { uuidv7 } from '../localDatabase/uuidv7.ts';
import { useSyncKick } from '../sync/OutboxSync.tsx';
import {
  applyRoutineEdit,
  emptyRoutine,
  routinesEqual,
  routineToSave,
  RoutineDayId,
  RoutineId,
  type Routine,
  type RoutineDay,
  type RoutineEdit,
} from './routine.ts';
import { useRoutineStoreFactory } from './RoutineStoreContext.ts';
import type { RoutineStore } from './routineStore.ts';
import { onRoutineReceived } from './routineSyncKind.ts';

export type RoutinesState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; routines: Routine[] };

/** Where a finished workout's day goes: the end of a saved routine, or a new routine holding only that day. */
export type DayDestination = { kind: 'routine'; id: RoutineId } | { kind: 'new'; name: string };

type RoutinesActions = {
  state: RoutinesState;
  reload: () => void;
  /** Saves a day into a routine, once however often it's called with that day; false when the routine is full or gone, or the database refused it. */
  saveDay: (day: RoutineDay, to: DayDestination) => Promise<boolean>;
  /** The routine being built in the editor, kept here so the exercise picker can add to it. */
  draft: Routine | null;
  /** True once the draft differs from what the editor opened with. */
  draftDirty: boolean;
  openDraft: (routine?: Routine) => void;
  editDraft: (edit: RoutineEdit) => void;
  /** Saves the draft and closes it; false when it has no name yet or the database refused it. */
  saveDraft: () => Promise<boolean>;
  closeDraft: () => void;
};

const RoutinesContext = createContext<RoutinesActions | null>(null);

/** The list after saving `routine`: replaced where it was, or added at the end as the newest. */
function withSaved(routines: Routine[], routine: Routine) {
  return routines.some((saved) => saved.id === routine.id)
    ? routines.map((saved) => (saved.id === routine.id ? routine : saved))
    : [...routines, routine];
}

export function useRoutines() {
  const value = useContext(RoutinesContext);

  if (value === null) {
    throw new Error('RoutinesProvider is missing');
  }

  return value;
}

export function RoutinesProvider({ children }: { children: ReactNode }) {
  const { session } = useSignedInSession();
  const userId = session?.user.id ?? null;

  return (
    <AccountRoutines key={userId ?? 'signed-out'} userId={userId}>
      {children}
    </AccountRoutines>
  );
}

export function AccountRoutines({
  children,
  userId,
}: {
  children: ReactNode;
  userId: string | null;
}) {
  const openStore = useRoutineStoreFactory();
  const kickSync = useSyncKick();
  const store = useRef<RoutineStore | null>(null);
  const stateVersion = useRef(0);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<RoutinesState>({ kind: 'loading' });
  const [draft, setDraft] = useState<Routine | null>(null);
  const latestDraft = useRef<Routine | null>(null);
  const openedDraft = useRef<Routine | null>(null);

  useEffect(() => {
    let cancelled = false;
    const version = ++stateVersion.current;

    async function load(id: string) {
      try {
        const opened = await openStore(id);
        const routines = await opened.list();

        if (!cancelled) {
          store.current = opened;

          if (stateVersion.current === version) {
            setState({ kind: 'ready', routines });
          }
        }
      } catch {
        if (!cancelled && stateVersion.current === version) {
          setState({ kind: 'failed' });
        }
      }
    }

    if (userId === null) {
      setState({ kind: 'ready', routines: [] });

      return;
    }

    void load(userId);

    return () => {
      cancelled = true;
    };
  }, [userId, attempt, openStore]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (userId === null) {
      return;
    }

    return onRoutineReceived((downloadedUserId) => {
      if (downloadedUserId === userId) {
        reload();
      }
    });
  }, [userId, reload]);

  const showDraft = useCallback((routine: Routine | null) => {
    latestDraft.current = routine;
    setDraft(routine);
  }, []);

  const openDraft = useCallback(
    (routine?: Routine) => {
      const initial =
        routine ??
        emptyRoutine({ id: RoutineId.parse(uuidv7()), firstDay: RoutineDayId.parse(uuidv7()) });

      openedDraft.current = initial;
      showDraft(initial);
    },
    [showDraft],
  );

  const editDraft = useCallback(
    (edit: RoutineEdit) => {
      const current = latestDraft.current;

      if (current !== null) {
        showDraft(applyRoutineEdit(current, edit));
      }
    },
    [showDraft],
  );

  const closeDraft = useCallback(() => {
    openedDraft.current = null;
    showDraft(null);
  }, [showDraft]);

  const saveDraft = useCallback(async () => {
    const current = latestDraft.current;
    const routine = current === null ? null : routineToSave(current);

    if (routine === null || store.current === null) {
      return false;
    }

    try {
      await store.current.save(routine);
      stateVersion.current += 1;
      kickSync();
    } catch {
      return false;
    }

    setState((previous) =>
      previous.kind === 'ready'
        ? { kind: 'ready', routines: withSaved(previous.routines, routine) }
        : previous,
    );
    openedDraft.current = null;
    showDraft(null);

    return true;
  }, [kickSync, showDraft]);

  const saveDay = useCallback(
    async (day: RoutineDay, to: DayDestination) => {
      const opened = store.current;

      if (opened === null) {
        return false;
      }

      try {
        // Read from the database, because a download may have changed the routine since the list was drawn.
        const routines = await opened.list();

        if (routines.some((routine) => routine.days.some((saved) => saved.id === day.id))) {
          stateVersion.current += 1;
          setState({ kind: 'ready', routines });

          return true;
        }

        const target =
          to.kind === 'new'
            ? { id: RoutineId.parse(uuidv7()), name: to.name, days: [] }
            : routines.find((routine) => routine.id === to.id);

        if (target === undefined) {
          return false;
        }

        const extended = applyRoutineEdit(target, { kind: 'append-day', day });
        const routine = extended === target ? null : routineToSave(extended);

        if (routine === null) {
          return false;
        }

        await opened.save(routine);
        stateVersion.current += 1;
        kickSync();
        setState({ kind: 'ready', routines: withSaved(routines, routine) });

        return true;
      } catch {
        return false;
      }
    },
    [kickSync],
  );

  const draftDirty =
    draft !== null && openedDraft.current !== null && !routinesEqual(draft, openedDraft.current);

  const actions = useMemo<RoutinesActions>(
    () => ({
      state,
      reload,
      saveDay,
      draft,
      draftDirty,
      openDraft,
      editDraft,
      saveDraft,
      closeDraft,
    }),
    [state, reload, saveDay, draft, draftDirty, openDraft, editDraft, saveDraft, closeDraft],
  );

  return <RoutinesContext value={actions}>{children}</RoutinesContext>;
}
