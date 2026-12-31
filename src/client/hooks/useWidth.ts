import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";

/** An element's content width in CSS px, kept current. Charts draw in real pixels so
 *  text and marks keep their size on every screen. */
export function useWidth<T extends HTMLElement>(fallback: number): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      if (el.clientWidth > 0) setW(el.clientWidth);
    };
    read();
    let frame: number | null = null;
    const ro = new ResizeObserver(() => {
      // Drawing the SVG can change the box height, so redraw outside the observer's delivery.
      frame ??= requestAnimationFrame(() => {
        frame = null;
        read();
      });
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (frame != null) cancelAnimationFrame(frame);
    };
  }, []);
  return [ref, w];
}
