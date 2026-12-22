/* Requests to the Deye Open API, directly or through the relay. A CDN block (a 403 that is
   not JSON) moves them to the configured relay for 15 minutes. */
import { errorText } from "../errorText";
import { fetchWithin } from "../fetchWithin";
import type { Sql } from "../station/storage/sql";
import { readAnswer, type Answer } from "./answer";
import { DeyeUnavailable } from "./errors";
import { DeyePauses } from "./pauses";

export interface TransportConfig {
  baseUrl: string;
  relay: { url: string; key: string } | null;
}

/** The clock and `fetch`, replaced in tests. `now` is unix seconds. */
export interface Outside { fetch: typeof fetch; now: () => number }

const RELAY_FOR_S = 15 * 60;
const TIMEOUT_MS = 15_000;

const isCdnBlock = (res: Response) => res.status === 403 && !/json/i.test(res.headers.get("content-type") ?? "");
const base = (url: string) => url.replace(/\/+$/, "");

export class DeyeTransport {
  private readonly pauses: DeyePauses;
  private made = 0;

  constructor(private readonly cfg: TransportConfig, private readonly sql: Sql, private readonly outside: Outside) {
    this.pauses = new DeyePauses(sql, outside.now);
  }

  /** Requests made since this object started: what Deye's monthly quota counts. */
  get requests(): number { return this.made; }

  /** POSTs JSON and returns the successful answer; `query` stays out of error messages. */
  async post(path: string, payload: object, { token, query = "" }: { token?: string; query?: string } = {}): Promise<Answer> {
    this.pauses.check(path);
    const headers = { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) };
    try {
      const res = await this.send(path + query, headers, JSON.stringify(payload))
        .catch((error: unknown) => { throw new DeyeUnavailable(path, `did not answer: ${errorText(error, 80)}`); });
      const answer = await readAnswer(res, path);
      this.pauses.answered(path);
      return answer;
    } catch (error) {
      if (error instanceof DeyeUnavailable) this.pauses.failed(path, error);
      else this.pauses.answered(path); // a refusal is an answer too
      throw error;
    }
  }

  private async send(target: string, headers: Record<string, string>, body: string): Promise<Response> {
    const { baseUrl, relay } = this.cfg, { fetch, now } = this.outside;
    const go = (url: string, extra?: Record<string, string>) => {
      this.made++;
      return fetchWithin(fetch, base(url) + target, { method: "POST", headers: { ...headers, ...extra }, body }, TIMEOUT_MS);
    };
    if (!relay) return go(baseUrl);
    const { relay_until } = this.sql.one<{ relay_until: number }>("SELECT relay_until FROM deye_auth")!;
    if (now() >= relay_until) {
      const direct = await go(baseUrl);
      if (!isCdnBlock(direct)) return direct;
      this.sql.run("UPDATE deye_auth SET relay_until = ?", now() + RELAY_FOR_S);
    }
    return go(relay.url, { "x-relay-key": relay.key });
  }
}
