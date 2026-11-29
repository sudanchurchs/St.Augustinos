import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Lightweight progressive rendering hook tailored for low-RAM (1 GB) / single-core devices:
 * - Renders only `initialCount` rows on first paint so the DOM stays tiny (<1,000 nodes).
 * - Automatically expands by `step` rows whenever the user scrolls near the bottom sentinel
 *   via native IntersectionObserver (zero scroll-event listener overhead).
 * - Resets cleanly whenever `resetKey` (e.g. search query, filter, tab) changes.
 */
export function useProgressiveSlice<T>(
  items: T[],
  options: { initialCount?: number; step?: number; resetKey?: string } = {}
) {
  const { initialCount = 50, step = 50, resetKey = '' } = options;
  const [visibleCount, setVisibleCount] = useState<number>(initialCount);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleCount(initialCount);
  }, [resetKey, initialCount]);

  const hasMore = visibleCount < items.length;

  const showMore = useCallback(() => {
    setVisibleCount((prev) => Math.min(items.length, prev + step));
  }, [items.length, step]);

  const showAll = useCallback(() => {
    setVisibleCount(items.length);
  }, [items.length]);

  useEffect(() => {
    if (!hasMore) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => Math.min(items.length, prev + step));
        }
      },
      { rootMargin: '240px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, items.length, step]);

  const visibleItems = hasMore ? items.slice(0, visibleCount) : items;

  return {
    visibleItems,
    visibleCount: visibleItems.length,
    totalCount: items.length,
    hasMore,
    remainingCount: Math.max(0, items.length - visibleItems.length),
    sentinelRef,
    showMore,
    showAll,
  };
}
