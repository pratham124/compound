import { CustomExerciseBody, SYNC_KIND_CUSTOM_EXERCISE } from '@compound/contracts';

import { createQueryBuilder } from '../db/queryBuilder.ts';
import { defineSyncKind } from '../sync/kinds.ts';
import type { WorkoutsDatabase } from './tables.ts';

const queries = createQueryBuilder<WorkoutsDatabase>();

export const customExerciseKind = defineSyncKind({
  kind: SYNC_KIND_CUSTOM_EXERCISE,
  body: CustomExerciseBody,
  write: async (query, { userId, itemId, body }) => {
    const { sql, parameters } = queries
      .insertInto('custom_exercises')
      .values({
        user_id: userId,
        id: itemId,
        name: body.name,
        primary_muscle: body.primaryMuscle,
        equipment: body.equipment,
      })
      .onConflict((conflict) =>
        conflict.columns(['user_id', 'id']).doUpdateSet((eb) => ({
          name: eb.ref('excluded.name'),
          primary_muscle: eb.ref('excluded.primary_muscle'),
          equipment: eb.ref('excluded.equipment'),
        })),
      )
      .compile();

    await query(sql, parameters);
  },
  storedBody: `(select json_build_object('name', c.name, 'primaryMuscle', c.primary_muscle, 'equipment', c.equipment)
    from custom_exercises c
   where c.user_id = v.user_id and c.id = v.item_id)`,
});
