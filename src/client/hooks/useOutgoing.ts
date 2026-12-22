import { useState } from "preact/hooks";

/** What to show while `wanted` is loading: the last thing there was, which is then
 *  `outgoing`, until its replacement is ready or has failed. A value must keep its
 *  identity between renders. */
export function useOutgoing<T>(wanted: T | undefined, failed: boolean): { shown: T | undefined; outgoing: boolean } {
  const [last, setLast] = useState(wanted);
  if (wanted !== undefined && wanted !== last) setLast(wanted);
  const shown = wanted ?? (failed ? undefined : last);
  return { shown, outgoing: wanted === undefined && shown !== undefined };
}
