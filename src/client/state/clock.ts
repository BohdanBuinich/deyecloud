/* The station's time as this page sees it. Phones' clocks can be minutes off, and a
   reading's age must be judged on the server's clock: every status carries the time it
   was built, and the page keeps the difference. */
export class ServerClock {
  private offset = 0;

  /** `serverTime` was received when the phone's clock read `local` (both unix seconds). */
  observe(serverTime: number, local = Date.now() / 1000): void {
    if (Number.isFinite(serverTime)) this.offset = serverTime - local;
  }

  /** Server time in unix seconds. */
  now(local = Date.now() / 1000): number {
    return local + this.offset;
  }
}

export const serverClock = new ServerClock();
