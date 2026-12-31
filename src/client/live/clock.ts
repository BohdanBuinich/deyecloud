/* The station's time as this page sees it. Phones' clocks can be minutes off, and a
   reading's age must be judged on the server's clock: every status carries the time it
   was built, and the page keeps the difference. It is a signal, so an age on screen is
   corrected at once, and it is saved with the data (cache.ts) for a page opened offline. */
import { signal } from "@preact/signals";

const localNow = () => Date.now() / 1000;

export class ServerClock {
  /** Seconds the server is ahead of this phone. */
  readonly offset = signal(0);

  /** `serverTime` was received when the phone's clock read `local` (both unix seconds). */
  observe(serverTime: number, local = localNow()): void {
    if (Number.isFinite(serverTime)) this.offset.value = serverTime - local;
  }

  /** Server time in unix seconds. */
  now(local = localNow()): number {
    return local + this.offset.value;
  }
}

export const serverClock = new ServerClock();
