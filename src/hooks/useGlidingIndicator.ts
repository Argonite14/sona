import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';

interface GliderGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Measures the currently active tab inside a positioned container so a separate
 * indicator element can glide between tabs instead of jumping. Coordinates are
 * relative to the container's padding box, ready for `position: absolute; top: 0; left: 0`.
 */
export function useGlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  activeSelector: string,
  activeKey: string | number,
): { gliderStyle: CSSProperties; ready: boolean } {
  const [geometry, setGeometry] = useState<GliderGeometry | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const measure = () => {
      const target = container.querySelector<HTMLElement>(activeSelector);
      if (!target) return;
      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const next: GliderGeometry = {
        x: targetRect.left - containerRect.left - container.clientLeft,
        y: targetRect.top - containerRect.top - container.clientTop,
        width: targetRect.width,
        height: targetRect.height,
      };
      setGeometry((prev) =>
        prev &&
        prev.x === next.x &&
        prev.y === next.y &&
        prev.width === next.width &&
        prev.height === next.height
          ? prev
          : next,
      );
    };

    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(container);
    const target = container.querySelector<HTMLElement>(activeSelector);
    if (target) observer.observe(target);
    window.addEventListener('resize', measure);
    // Fonts can settle after first paint; re-measure once they are ready.
    if (document.fonts?.ready) void document.fonts.ready.then(measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [containerRef, activeSelector, activeKey]);

  useLayoutEffect(() => {
    if (!geometry || ready) return;
    // Enable transitions only after the indicator has been placed once, so it
    // appears under the first tab rather than sliding in from the corner.
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, [geometry, ready]);

  const gliderStyle: CSSProperties = geometry
    ? {
        width: geometry.width,
        height: geometry.height,
        transform: `translate3d(${geometry.x}px, ${geometry.y}px, 0)`,
      }
    : { opacity: 0 };

  return { gliderStyle, ready };
}
