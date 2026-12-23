import type { WeightUnit } from './workout.ts';

type WeightFieldOf = { bodyOnly: boolean; unit: WeightUnit };

/** The weight column's heading: on a body-only exercise a typed weight is added to the body's own. */
export function weightColumn({ bodyOnly, unit }: WeightFieldOf) {
  return bodyOnly ? `+ ${unit}` : unit;
}

/** What a screen reader says for one set's weight field. */
export function weightFieldSpoken({
  bodyOnly,
  unit,
  setLabel,
}: WeightFieldOf & { setLabel: string }) {
  return bodyOnly
    ? {
        label: `${setLabel} added weight in ${unit}`,
        hint: 'Optional; leave blank for bodyweight alone.',
      }
    : { label: `${setLabel} weight in ${unit}`, hint: 'Optional; leave blank for bodyweight.' };
}
