/* The ways a Deye call can fail. */

/** Deye understood the call and will not do it. */
export class DeyeRefusal extends Error {
  constructor(
    path: string,
    readonly code: string,
    readonly reason: string,
    readonly status: number,
  ) {
    super(`Deye ${path} refused: ${[code, reason].filter(Boolean).join(" ").slice(0, 80) || `HTTP ${status}`}`);
    this.name = "DeyeRefusal";
  }
}

/** Deye could not answer: no connection, a server error, too many calls, or a page instead of
 *  JSON. `detail` stays out of public errors. */
export class DeyeUnavailable extends Error {
  readonly detail: string | undefined;
  /** Deye counts calls per application, so being over the limit concerns every path. */
  readonly overLimit: boolean;
  /** Seconds Deye asked to wait. */
  readonly retryAfter: number | undefined;

  constructor(
    path: string,
    reason: string,
    { detail, overLimit = false, retryAfter }: { detail?: string; overLimit?: boolean; retryAfter?: number } = {},
  ) {
    super(`Deye ${path} ${reason}`);
    this.name = "DeyeUnavailable";
    this.detail = detail;
    this.overLimit = overLimit;
    this.retryAfter = retryAfter;
  }
}

/** The call was not made: Deye is left alone until `until`. */
export class DeyeHold extends Error {
  constructor(
    message: string,
    readonly until: number,
  ) {
    super(message);
    this.name = "DeyeHold";
  }
}
