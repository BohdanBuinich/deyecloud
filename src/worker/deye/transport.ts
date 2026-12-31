/* Requests to the Deye Open API. */
import { errorText } from "../errorText";
import { fetchWithin } from "../fetchWithin";
import type { Sql } from "../station/storage/sql";
import { readAnswer, type Answer } from "./answer";
import { DeyeUnavailable } from "./errors";
import { DeyePauses } from "./pauses";

export interface TransportConfig {
  baseUrl: string;
}

/** The clock and `fetch`, replaced in tests. `now` is unix seconds. */
export interface Outside {
  fetch: typeof fetch;
  now: () => number;
}

const TIMEOUT_MS = 15_000;

export class DeyeTransport {
  private readonly pauses: DeyePauses;
  private made = 0;

  constructor(
    private readonly cfg: TransportConfig,
    sql: Sql,
    private readonly outside: Outside,
  ) {
    this.pauses = new DeyePauses(sql, outside.now);
  }

  /** Requests made since this object started: what Deye's monthly quota counts. */
  get requests(): number {
    return this.made;
  }

  /** POSTs JSON and returns the successful answer; `query` stays out of error messages. */
  async post(
    path: string,
    payload: object,
    { token, query = "" }: { token?: string; query?: string } = {},
  ): Promise<Answer> {
    this.pauses.check(path);
    const headers = { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) };
    try {
      const res = await this.send(path + query, headers, JSON.stringify(payload)).catch((error: unknown) => {
        throw new DeyeUnavailable(path, `did not answer: ${errorText(error, 80)}`);
      });
      const answer = await readAnswer(res, path);
      this.pauses.answered(path);
      return answer;
    } catch (error) {
      if (error instanceof DeyeUnavailable) this.pauses.failed(path, error);
      else this.pauses.answered(path); // a refusal is an answer too
      throw error;
    }
  }

  private send(target: string, headers: Record<string, string>, body: string): Promise<Response> {
    this.made++;
    return fetchWithin(this.outside.fetch, this.cfg.baseUrl + target, { method: "POST", headers, body }, TIMEOUT_MS);
  }
}
