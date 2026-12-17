export type Chunk = { x: number; width: number };

export type FlapPaths = { fill: string; folds: string };

export type ProteinBarLayout = {
  width: number;
  /** Left and right edges of the bar body, inside the crimped ends. */
  x0: number;
  x1: number;
  chunks: readonly Chunk[];
};

export const BAR_HEIGHT = 40;
export const BODY_TOP = 6;
export const BODY_HEIGHT = 28;
export const CRIMP_WIDTH = 9;
export const SET_GAP = 2;
export const EXERCISE_GAP = 6;
export const LABEL_WIDTH = 44;
export const LABEL_HEIGHT = 8;
export const LABEL_TOP = BODY_TOP + 7;

const CHUNK_INSET = 2;
const TEAR_JAG = [0, 2.5, -1, 3, 0.5, 2, -1.5, 2.5, 0] as const;
const CRIMP_STEPS = 7;
const FLAP_FOLD = 11;

export function proteinBarLayout({
  width,
  segments,
}: {
  width: number;
  segments: readonly number[];
}): ProteinBarLayout {
  const x0 = CRIMP_WIDTH;
  const x1 = width - CRIMP_WIDTH;
  const filled = segments.filter((count) => count > 0);
  const total = filled.reduce((sum, count) => sum + count, 0);
  const chunks: Chunk[] = [];

  if (total > 0) {
    const gaps = (total - 1) * SET_GAP + (filled.length - 1) * (EXERCISE_GAP - SET_GAP);
    const chunkWidth = (x1 - x0 - 2 * CHUNK_INSET - gaps) / total;
    let x = x0 + CHUNK_INSET;

    filled.forEach((count, exercise) => {
      for (let set = 0; set < count; set += 1) {
        chunks.push({ x, width: chunkWidth });
        x += chunkWidth + SET_GAP;
      }

      if (exercise < filled.length - 1) {
        x += EXERCISE_GAP - SET_GAP;
      }
    });
  }

  return { width, x0, x1, chunks };
}

/** Where the wrapper is torn: its left edge at the start, just past the last done chunk, and off the right end once all are done. */
export function tearX({ layout, done }: { layout: ProteinBarLayout; done: number }): number {
  const { chunks } = layout;

  if (chunks.length === 0 || done <= 0) {
    return layout.x0;
  }

  if (done >= chunks.length) {
    return layout.width;
  }

  const last = chunks[done - 1];

  return last === undefined ? layout.x0 : last.x + last.width + SET_GAP / 2;
}

export function labelX(layout: ProteinBarLayout): number {
  return (layout.x0 + layout.x1) / 2 - LABEL_WIDTH / 2;
}

export function labelVisible({
  layout,
  tear,
}: {
  layout: ProteinBarLayout;
  tear: number;
}): boolean {
  'worklet';

  return (layout.x0 + layout.x1) / 2 - LABEL_WIDTH / 2 > tear + 6;
}

export function tearJagPoints(tear: number): [number, number][] {
  'worklet';
  const last = TEAR_JAG.length - 1;

  return TEAR_JAG.map((offset, index): [number, number] => [
    tear + offset,
    BODY_TOP - 1 + (index * (BODY_HEIGHT + 2)) / last,
  ]);
}

/** The wrapper body: a rounded block while untorn, otherwise everything right of the jagged tear. */
export function wrapperPath({ layout, tear }: { layout: ProteinBarLayout; tear: number }): string {
  'worklet';
  const top = BODY_TOP - 1;
  const bottom = BODY_TOP + BODY_HEIGHT + 1;
  const { x0, x1 } = layout;

  if (tear <= x0) {
    return `M${x1} ${top} L${x0 + 3} ${top} Q${x0} ${top} ${x0} ${top + 3} L${x0} ${bottom - 3} Q${x0} ${bottom} ${x0 + 3} ${bottom} L${x1} ${bottom} Z`;
  }

  const edge = Math.min(tear, x1);
  let path = `M${x1} ${top}`;

  for (const [x, y] of tearJagPoints(edge)) {
    path += ` L${x.toFixed(2)} ${y.toFixed(2)}`;
  }

  return `${path} L${x1} ${bottom} Z`;
}

/** The peeled flap, folded back left over the bar. `open` is 0 edge-on to 1 fully folded out. */
export function flapPaths({ tear, open }: { tear: number; open: number }): FlapPaths {
  'worklet';
  const top = BODY_TOP - 1;
  const at = (offset: number) => (tear + offset * open).toFixed(2);
  const y = (offset: number) => BODY_TOP + offset;

  return {
    fill: `M${at(1)} ${top} L${at(-FLAP_FOLD)} ${y(3)} L${at(-7)} ${y(14)} L${at(2.5)} ${y(9)} Z`,
    folds: `M${at(-FLAP_FOLD)} ${y(3)} L${at(-7)} ${y(14)} M${at(1)} ${top} L${at(-FLAP_FOLD)} ${y(3)}`,
  };
}

/** A heat-sealed end: ridged, with a zigzag outer edge. `direction` is 1 for the right end, -1 for the left. */
export function crimpPath({ x, direction }: { x: number; direction: 1 | -1 }): string {
  const top = BODY_TOP - 3;
  const outer = x + direction * CRIMP_WIDTH;
  let path = `M${x} ${top}`;

  for (let step = 0; step <= CRIMP_STEPS; step += 1) {
    const y = top + (step * (BODY_HEIGHT + 6)) / CRIMP_STEPS;
    path += ` L${outer + (step % 2 === 1 ? -direction * 2.5 : 0)} ${y}`;
  }

  return `${path} L${x} ${BODY_TOP + BODY_HEIGHT + 3} Z`;
}

export function crimpRidges({ x, direction }: { x: number; direction: 1 | -1 }): number[] {
  return [1, 2, 3].map((ridge) => x + direction * ridge * 2.2);
}

export function drizzlePath(layout: ProteinBarLayout): string {
  const { x0, x1 } = layout;
  let path = `M${x0 + 2} ${BODY_TOP + 9}`;

  for (let x = x0 + 2; x <= x1 - 2; x += 6) {
    path += ` Q${x + 3} ${BODY_TOP + (Math.floor(x / 6) % 2 === 1 ? 5 : 13)} ${x + 6} ${BODY_TOP + 9}`;
  }

  return path;
}
