import {
  labelVisible,
  proteinBarLayout,
  tearJagPoints,
  tearX,
  wrapperPath,
  BODY_HEIGHT,
  BODY_TOP,
} from './proteinBarLayout.ts';

const layout = proteinBarLayout({ width: 250, segments: [3, 3, 3] });

describe('protein bar layout', () => {
  it('makes one chunk per set', () => {
    expect(layout.chunks).toHaveLength(9);
  });

  it('spans the inner width exactly, 2pt in from each end', () => {
    expect(layout.chunks[0]?.x).toBeCloseTo(layout.x0 + 2);
    const last = layout.chunks.at(-1);
    expect((last?.x ?? 0) + (last?.width ?? 0)).toBeCloseTo(layout.x1 - 2);
  });

  it('leaves 2pt between sets and 6pt between exercises', () => {
    const gap = (index: number) =>
      (layout.chunks[index + 1]?.x ?? 0) -
      ((layout.chunks[index]?.x ?? 0) + (layout.chunks[index]?.width ?? 0));

    expect(gap(0)).toBeCloseTo(2);
    expect(gap(2)).toBeCloseTo(6);
    expect(gap(5)).toBeCloseTo(6);
  });

  it('gives a single set the whole bar without a gap', () => {
    const single = proteinBarLayout({ width: 250, segments: [1] });
    expect(single.chunks).toHaveLength(1);
    expect(single.chunks[0]?.x).toBeCloseTo(single.x0 + 2);
    expect(single.chunks[0]?.width ?? 0).toBeCloseTo(single.x1 - single.x0 - 4);
  });

  it('has no chunks without sets, and an exercise with no sets adds no gap', () => {
    expect(proteinBarLayout({ width: 250, segments: [] }).chunks).toEqual([]);
    expect(proteinBarLayout({ width: 250, segments: [0, 0] }).chunks).toEqual([]);
    const withEmpty = proteinBarLayout({ width: 250, segments: [2, 0, 2] });
    const without = proteinBarLayout({ width: 250, segments: [2, 2] });
    expect(withEmpty.chunks).toEqual(without.chunks);
  });
});

describe('tear position', () => {
  it('starts at the bar body and sits just past the last done chunk', () => {
    expect(tearX({ layout, done: 0 })).toBe(layout.x0);
    const fourth = layout.chunks[3];
    expect(tearX({ layout, done: 4 })).toBeCloseTo((fourth?.x ?? 0) + (fourth?.width ?? 0) + 1);
  });

  it('leaves the bar when every set is done, even past the total', () => {
    expect(tearX({ layout, done: 9 })).toBe(250);
    expect(tearX({ layout, done: 12 })).toBe(250);
  });

  it('keeps the wrapper on when there are no sets', () => {
    const empty = proteinBarLayout({ width: 250, segments: [] });
    expect(tearX({ layout: empty, done: 0 })).toBe(empty.x0);
    expect(tearX({ layout: empty, done: 3 })).toBe(empty.x0);
  });

  it('hides the PROTEIN label once the tear passes it', () => {
    expect(labelVisible({ layout, tear: tearX({ layout, done: 0 }) })).toBe(true);
    expect(labelVisible({ layout, tear: tearX({ layout, done: 2 }) })).toBe(true);
    expect(labelVisible({ layout, tear: tearX({ layout, done: 5 }) })).toBe(false);
  });
});

describe('tear edge', () => {
  it('keeps every jag point within the bar body height', () => {
    for (const [, y] of tearJagPoints(100)) {
      expect(y).toBeGreaterThanOrEqual(BODY_TOP - 1);
      expect(y).toBeLessThanOrEqual(BODY_TOP + BODY_HEIGHT + 1);
    }
  });

  it('draws a rounded block untorn and a jagged edge once torn', () => {
    expect(wrapperPath({ layout, tear: layout.x0 })).toContain('Q');
    const torn = wrapperPath({ layout, tear: 100 });
    expect(torn).not.toContain('Q');
    expect(torn.split('L').length).toBeGreaterThan(9);
  });
});
