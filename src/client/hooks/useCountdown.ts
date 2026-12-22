import { useEffect, useState } from "preact/hooks";

/** Whole seconds left until `until` (ms epoch), ticking every second; 0 once passed. */
export function useCountdown(until: number): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const read = () => Math.max(0, Math.ceil((until - Date.now()) / 1000));
    setLeft(read());
    if (until <= Date.now()) return;
    const timer = setInterval(() => {
      const seconds = read();
      setLeft(seconds);
      if (!seconds) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return left;
}
