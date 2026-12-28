import {
  Exercise,
  SYNC_KIND_CUSTOM_EXERCISE,
  SYNC_KIND_ROUTINE,
  SYNC_KIND_WORKOUT,
  SyncPullPage,
  UserId,
  type CustomExerciseBody,
  type RoutineBody,
  type WorkoutBody,
} from '@compound/contracts';

import { uuidv7 } from '../identity/uuidv7.ts';
import { cookieHeader, signInByEmail, type startIdentity } from '../identity/testkit.ts';

type Identity = Awaited<ReturnType<typeof startIdentity>>;

export async function signedInPerson(identity: Identity) {
  const { response } = await signInByEmail(identity.client, identity.sentCodes);
  const headers = { cookie: cookieHeader(response) };
  const me = await identity.client.inject({ method: 'GET', url: '/me', headers });

  return { headers, userId: UserId.parse(me.json<{ id: string }>().id) };
}

/** A finished workout of one exercise with the given sets. */
export function finishedWorkout(
  sets: { reps: number; weight: number | null }[] = [{ reps: 5, weight: 100 }],
): WorkoutBody {
  return {
    startedAt: Date.UTC(2026, 10, 20, 17, 0),
    finishedAt: Date.UTC(2026, 10, 20, 18, 0),
    routineDay: null,
    exercises: [
      {
        id: uuidv7(),
        exerciseId: Exercise.shape.id.parse('Barbell_Squat'),
        sets: sets.map((set) => ({ id: uuidv7(), unit: 'kg', ...set })),
      },
    ],
  };
}

export type Change = {
  key: string;
  kind: string;
  itemId: string;
  changedAt: number;
  body: unknown;
};

export type WorkoutChange = Change & { body: WorkoutBody };

export function workoutChange(
  itemId: string,
  body: WorkoutBody,
  changedAt = body.finishedAt,
): WorkoutChange {
  return { key: uuidv7(changedAt), kind: SYNC_KIND_WORKOUT, itemId, changedAt, body };
}

/** A routine of the given days, each a list of `[exerciseId, sets, reps]` targets, with fresh ids. */
export function routine(
  name: string,
  days: { name: string; exercises: [string, number, number][] }[],
): RoutineBody {
  return {
    name,
    currentSince: null,
    days: days.map((day) => ({
      id: uuidv7(),
      name: day.name,
      exercises: day.exercises.map(([exerciseId, sets, reps]) => ({
        id: uuidv7(),
        exerciseId: Exercise.shape.id.parse(exerciseId),
        sets,
        reps,
      })),
    })),
  };
}

export type RoutineChange = Change & { body: RoutineBody };

export function routineChange(
  itemId: string,
  body: RoutineBody,
  changedAt = Date.UTC(2026, 11, 1, 9, 0),
): RoutineChange {
  return { key: uuidv7(changedAt), kind: SYNC_KIND_ROUTINE, itemId, changedAt, body };
}

export function customExerciseChange(
  itemId: string,
  body: Partial<CustomExerciseBody> = {},
  changedAt = Date.UTC(2026, 11, 1, 9, 0),
): Change & { body: CustomExerciseBody } {
  return {
    key: uuidv7(changedAt),
    kind: SYNC_KIND_CUSTOM_EXERCISE,
    itemId,
    changedAt,
    body: { name: 'Landmine twist', primaryMuscle: 'abdominals', equipment: 'barbell', ...body },
  };
}

export function upload(identity: Identity, headers: { cookie: string }, changes: Change[]) {
  return identity.client.inject({
    method: 'POST',
    url: '/sync/changes',
    headers,
    payload: { changes },
  });
}

export function pull(
  identity: Identity,
  headers: { cookie?: string },
  query: { kind: string; after?: string },
) {
  return identity.client.inject({ method: 'GET', url: '/sync/changes', headers, query });
}

/** Every page of one kind from `after` on, as a fresh install would download them. */
export async function pullAll(
  identity: Identity,
  headers: { cookie: string },
  { kind, after }: { kind: string; after?: string | undefined },
) {
  const items: SyncPullPage['items'] = [];
  let cursor = after;
  let pages = 0;

  for (;;) {
    const response = await pull(
      identity,
      headers,
      cursor === undefined ? { kind } : { kind, after: cursor },
    );

    const page = SyncPullPage.parse(response.json());

    items.push(...page.items);
    pages += 1;
    cursor = page.cursor ?? undefined;

    if (!page.more) {
      return { items, cursor, pages };
    }
  }
}
