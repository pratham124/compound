import { useLayoutEffect, useRef, type RefObject } from 'react';

/** A ref that always holds the value from the latest committed render, so a stable callback can read current state without changing identity. */
export function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);

  useLayoutEffect(() => {
    ref.current = value;
  });

  return ref;
}
