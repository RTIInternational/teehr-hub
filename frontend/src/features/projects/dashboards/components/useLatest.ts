import { useLayoutEffect, useRef } from 'react';

/**
 * A ref that always holds the latest ``value``, for callbacks registered once (map and
 * editor events) to read. It's updated after each commit, before any effect or event
 * handler runs: writing a ref while rendering is unsafe, since React may render without
 * committing.
 */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
