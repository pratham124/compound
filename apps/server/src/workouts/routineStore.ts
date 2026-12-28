import { RoutineBody, SYNC_KIND_ROUTINE } from '@compound/contracts';
import type { CompiledQuery } from 'kysely';
import type pg from 'pg';

import { createQueryBuilder } from '../db/queryBuilder.ts';
import type { UserQuery } from '../identity/profileStore.ts';
import { defineSyncKind } from '../sync/kinds.ts';
import type { WorkoutsDatabase } from './tables.ts';

const queries = createQueryBuilder<WorkoutsDatabase>();

function send(query: UserQuery, compiled: CompiledQuery): Promise<pg.QueryResult> {
  return query(compiled.sql, compiled.parameters);
}

/** A routine replaces whatever was stored under its id: its days are deleted (their exercises go by cascade) and the body's days and exercises are inserted under the phone's ids. */
export const routineKind = defineSyncKind({
  kind: SYNC_KIND_ROUTINE,
  body: RoutineBody,
  write: async (query, { userId, itemId, body }) => {
    await send(
      query,
      queries
        .insertInto('routines')
        .values({
          user_id: userId,
          id: itemId,
          name: body.name,
          current_since: body.currentSince === null ? null : new Date(body.currentSince),
        })
        .onConflict((conflict) =>
          conflict.columns(['user_id', 'id']).doUpdateSet((eb) => ({
            name: eb.ref('excluded.name'),
            current_since: eb.ref('excluded.current_since'),
          })),
        )
        .compile(),
    );

    await send(
      query,
      queries
        .deleteFrom('routine_days')
        .where('user_id', '=', userId)
        .where('routine_id', '=', itemId)
        .compile(),
    );

    if (body.days.length === 0) {
      return;
    }

    await send(
      query,
      queries
        .insertInto('routine_days')
        .values(
          body.days.map((day, position) => ({
            user_id: userId,
            routine_id: itemId,
            id: day.id,
            position,
            name: day.name,
          })),
        )
        .compile(),
    );

    const exercises = body.days.flatMap((day) =>
      day.exercises.map((exercise, position) => ({
        user_id: userId,
        routine_day_id: day.id,
        id: exercise.id,
        position,
        exercise_id: exercise.exerciseId,
        target_sets: exercise.sets,
        target_reps: exercise.reps,
      })),
    );

    if (exercises.length > 0) {
      await send(query, queries.insertInto('routine_day_exercises').values(exercises).compile());
    }
  },
  storedBody: `(select json_build_object(
      'name', r.name,
      'currentSince', (extract(epoch from r.current_since) * 1000)::bigint,
      'days', coalesce((
        select json_agg(json_build_object(
          'id', d.id,
          'name', d.name,
          'exercises', coalesce((
            select json_agg(json_build_object('id', e.id, 'exerciseId', e.exercise_id, 'sets', e.target_sets, 'reps', e.target_reps) order by e.position)
              from routine_day_exercises e
             where e.user_id = d.user_id and e.routine_day_id = d.id
          ), '[]'::json)
        ) order by d.position)
          from routine_days d
         where d.user_id = r.user_id and d.routine_id = r.id
      ), '[]'::json))
    from routines r
   where r.user_id = v.user_id and r.id = v.item_id)`,
});
