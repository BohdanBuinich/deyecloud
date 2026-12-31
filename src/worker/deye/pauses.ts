/* Leaving Deye alone while it cannot answer. The first failure costs nothing but the
   minute until the next collection; further ones in a row double the pause. A server error
   pauses its own path, being over the call limit pauses every path. The pauses are stored,
   because the station object can leave memory between two collections. */
import { MINUTE_S } from "../../shared/durations";
import { backoff } from "../backoff";
import type { Sql } from "../station/storage/sql";
import { upsert } from "../station/storage/upsert";
import { DeyeHold, type DeyeUnavailable } from "./errors";

const EVERY_PATH = "*";
const FIRST_S = MINUTE_S;
/** The longest pauses. A server that recovers should be noticed soon; a limit needs calls to stop. */
const MAX_S = { serverError: 5 * MINUTE_S, overLimit: 15 * MINUTE_S };
/** A pause ends a little early, so that the collection due at its end is made. */
const EARLY_S = 10;

interface Pause {
  path: string;
  fails: number;
  until: number;
  reason: string;
}

const savePause = upsert("deye_pauses", "path", ["fails", "until", "reason"], "replace");

export class DeyePauses {
  constructor(
    private readonly sql: Sql,
    private readonly now: () => number,
  ) {}

  private of(path: string): Pause[] {
    return this.sql.all<Pause>("SELECT * FROM deye_pauses WHERE path IN (?, ?)", path, EVERY_PATH);
  }

  /** Throws a `DeyeHold` when `path` is not to be called now. */
  check(path: string): void {
    const now = this.now(),
      pause = this.of(path).find(({ until }) => until > now);
    if (pause) throw new DeyeHold(`${pause.reason}; asking again in ${pause.until - now} s`, pause.until);
  }

  /** Calls made together fail together: only the first of them lengthens the pause. */
  failed(path: string, { message, overLimit, retryAfter = 0 }: DeyeUnavailable): void {
    const now = this.now(),
      scope = overLimit ? EVERY_PATH : path;
    const last = this.of(path).find((pause) => pause.path === scope);
    if (last && last.until > now) return;
    const fails = (last?.fails ?? 0) + 1,
      max = overLimit ? MAX_S.overLimit : MAX_S.serverError;
    const until = now + Math.max(backoff(fails, FIRST_S, max) - EARLY_S, Math.min(retryAfter, MAX_S.overLimit));
    savePause(this.sql, { path: scope, fails, until, reason: message.slice(0, 200) });
  }

  /** An answer ends the pauses that had run out; one just set by a parallel call stays. */
  answered(path: string): void {
    if (this.of(path).length)
      this.sql.run("DELETE FROM deye_pauses WHERE path IN (?, ?) AND until <= ?", path, EVERY_PATH, this.now());
  }
}
