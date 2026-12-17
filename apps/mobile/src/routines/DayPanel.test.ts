import {
  HYDRATE_CARD_BATCH,
  INITIAL_CARD_BATCH,
  interactiveCardRange,
  nextMountedCardCount,
} from './DayPanel.tsx';

describe('interactiveCardRange', () => {
  it('returns null for inactive panels and empty days', () => {
    expect(interactiveCardRange({ scrollBand: 0, cardCount: 50, active: false })).toBeNull();
    expect(interactiveCardRange({ scrollBand: 0, cardCount: 0, active: true })).toBeNull();
  });

  it('bounds initial interactive cards on a 50-card day and advances the window as the user scrolls', () => {
    const initial = interactiveCardRange({ scrollBand: 0, cardCount: 50, active: true });

    expect(initial).toEqual({ start: 0, end: 4 });

    const scrolled = interactiveCardRange({ scrollBand: 5, cardCount: 50, active: true });

    expect(scrolled).not.toBeNull();
    expect(scrolled?.start).toBeGreaterThan(0);
    expect(scrolled?.end).toBeGreaterThan(initial?.end ?? 0);
    expect(scrolled?.end).toBeLessThan(50);

    const bottom = interactiveCardRange({ scrollBand: 30, cardCount: 50, active: true });

    expect(bottom?.end).toBe(49);
  });
});

describe('nextMountedCardCount', () => {
  it('grows by one batch per tick while active and pauses when inactive or dragging', () => {
    expect(
      nextMountedCardCount({
        currentCount: INITIAL_CARD_BATCH,
        cardCount: 50,
        active: true,
        dragging: false,
      }),
    ).toBe(INITIAL_CARD_BATCH + HYDRATE_CARD_BATCH);
    expect(
      nextMountedCardCount({
        currentCount: INITIAL_CARD_BATCH,
        cardCount: 50,
        active: false,
        dragging: false,
      }),
    ).toBe(INITIAL_CARD_BATCH);
    expect(
      nextMountedCardCount({
        currentCount: INITIAL_CARD_BATCH,
        cardCount: 50,
        active: true,
        dragging: true,
      }),
    ).toBe(INITIAL_CARD_BATCH);
    expect(
      nextMountedCardCount({
        currentCount: 48,
        cardCount: 50,
        active: true,
        dragging: false,
      }),
    ).toBe(50);
  });
});
