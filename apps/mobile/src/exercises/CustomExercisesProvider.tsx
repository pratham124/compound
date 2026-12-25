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
import { useSyncKick } from '../sync/OutboxSync.tsx';
import { bundledCatalogue, withCustomExercises } from './catalogue.ts';
import type { CustomExercise } from './customExercise.ts';
import { useCustomExerciseStoreFactory } from './CustomExerciseStoreContext.ts';
import { onCustomExerciseReceived } from './customExerciseSyncKind.ts';

type CustomExercisesActions = {
  /** True when the phone's database couldn't be read, so the person's own exercises are missing from the catalogue. */
  failed: boolean;
  reload: () => void;
  /** False when the database refused it. Saving the same exercise again replaces it, so a retry never adds a second one. */
  save: (exercise: CustomExercise) => Promise<boolean>;
};

const CatalogueContext = createContext(bundledCatalogue);
const CustomExercisesContext = createContext<CustomExercisesActions | null>(null);

/** Every exercise this person can pick: the bundled ones and their own. */
export function useCatalogue() {
  return useContext(CatalogueContext);
}

export function useCustomExercises() {
  const value = useContext(CustomExercisesContext);

  if (value === null) {
    throw new Error('CustomExercisesProvider is missing');
  }

  return value;
}

export function CustomExercisesProvider({ children }: { children: ReactNode }) {
  const { session } = useSignedInSession();
  const userId = session?.user.id ?? null;

  return (
    <AccountCustomExercises key={userId ?? 'signed-out'} userId={userId}>
      {children}
    </AccountCustomExercises>
  );
}

export function AccountCustomExercises({
  children,
  userId,
}: {
  children: ReactNode;
  userId: string | null;
}) {
  const openStore = useCustomExerciseStoreFactory();
  const kickSync = useSyncKick();
  const mounted = useRef(false);
  const latestRead = useRef(0);
  /** False while the database is being read, or when it couldn't be: `custom` may then be missing exercises. */
  const upToDate = useRef(false);
  const [custom, setCustom] = useState<readonly CustomExercise[]>([]);
  const [failed, setFailed] = useState(false);

  const read = useCallback(async () => {
    if (userId === null || !mounted.current) {
      return;
    }

    const version = ++latestRead.current;
    const isCurrent = () => mounted.current && latestRead.current === version;

    upToDate.current = false;

    try {
      const stored = await (await openStore(userId)).list();

      if (isCurrent()) {
        upToDate.current = true;
        setCustom(stored);
        setFailed(false);
      }
    } catch {
      if (isCurrent()) {
        setFailed(true);
      }
    }
  }, [openStore, userId]);

  useEffect(() => {
    mounted.current = true;
    void read();

    const stopListening = onCustomExerciseReceived((downloadedUserId) => {
      if (downloadedUserId === userId) {
        void read();
      }
    });

    return () => {
      mounted.current = false;
      stopListening();
    };
  }, [read, userId]);

  const save = useCallback(
    async (exercise: CustomExercise) => {
      if (userId === null) {
        return false;
      }

      try {
        await (await openStore(userId)).save(exercise);
      } catch {
        return false;
      }

      // Someone else may be signed in by now, and the kick would run their sync. This one uploads at the next sign-in.
      if (!mounted.current) {
        return true;
      }

      kickSync();
      // Shown even if the read below fails, or the page opened for it next would say it isn't found.
      setCustom((previous) => [...previous.filter(({ id }) => id !== exercise.id), exercise]);

      // A read already running may have started before the save, so it is replaced by one that includes it.
      if (!upToDate.current) {
        await read();
      }

      return true;
    },
    [kickSync, openStore, read, userId],
  );

  const catalogue = useMemo(() => withCustomExercises(custom), [custom]);

  const actions = useMemo<CustomExercisesActions>(
    () => ({ failed, reload: () => void read(), save }),
    [failed, read, save],
  );

  return (
    <CustomExercisesContext value={actions}>
      <CatalogueContext value={catalogue}>{children}</CatalogueContext>
    </CustomExercisesContext>
  );
}
