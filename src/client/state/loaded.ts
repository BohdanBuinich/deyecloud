/* What screens have loaded since the page opened, so that one shown again starts with it
   instead of a placeholder. Signing out starts an empty store. */
import { serverClock } from "./clock";

const KEPT = 60;

/** An answer, and the server time it came at. */
export interface Answer<T> { data: T; at: number }

let store = new Map<string, Answer<unknown>>();

export const recall = <T>(key: string): Answer<T> | undefined => store.get(key) as Answer<T> | undefined;

/** Taken before asking: an answer that comes after a sign-out goes to the store of the
 *  session that asked, which nobody reads any more. */
export function keeper(): <T>(key: string, data: T) => Answer<T> {
  const mine = store;
  return (key, data) => {
    const answer = { data, at: serverClock.now() };
    mine.delete(key);
    mine.set(key, answer);
    if (mine.size > KEPT) mine.delete(mine.keys().next().value!);
    return answer;
  };
}

export const forgetLoaded = (): void => { store = new Map(); };
