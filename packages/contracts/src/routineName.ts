import { z } from 'zod';

export const ROUTINE_NAME_MAX = 60;

/** The name of a routine or of one of its days. */
export const RoutineName = z
  .string()
  .trim()
  .min(1, 'A name must not be blank')
  .max(ROUTINE_NAME_MAX);
