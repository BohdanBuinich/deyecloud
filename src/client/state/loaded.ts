/* Each session owns its cached screen data. A request holds the cache it started with. */
import { serverClock } from "../live/clock";

const KEPT = 60;

export interface Answer<T> {
  data: T;
  at: number;
}

class ScreenCache {
  private readonly answers = new Map<string, Answer<unknown>>();

  recall<T>(key: string): Answer<T> | undefined {
    return this.answers.get(key) as Answer<T> | undefined;
  }

  keep<T>(key: string, data: T): Answer<T> {
    const answer = { data, at: serverClock.now() };
    this.answers.delete(key);
    this.answers.set(key, answer);
    if (this.answers.size > KEPT) this.answers.delete(this.answers.keys().next().value!);
    return answer;
  }
}

let cache = new ScreenCache();
export const screenCache = () => cache;
export const forgetLoaded = (): void => {
  cache = new ScreenCache();
};
