/* Requests to the Deye Open API, directly or through the relay. A CDN block (a 403 that is
   not JSON) moves them to the configured relay for 15 minutes. */
import { fetchWithin } from "../fetchWithin";
import { readEnvelope, type Envelope } from "./envelope";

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
  private relayUntil = 0;

  constructor(private readonly cfg: TransportConfig, private readonly outside: Outside) {}

  /** POSTs JSON; `query` stays out of error messages. */
  async post(path: string, payload: object, { token, query = "" }: { token?: string; query?: string } = {}): Promise<Envelope> {
    const headers = { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) };
    return readEnvelope(await this.send(path + query, headers, JSON.stringify(payload)), path);
  }

  private async send(target: string, headers: Record<string, string>, body: string): Promise<Response> {
    const { baseUrl, relay } = this.cfg;
    const go = (url: string, extra?: Record<string, string>) =>
      fetchWithin(this.outside.fetch, base(url) + target, { method: "POST", headers: { ...headers, ...extra }, body }, TIMEOUT_MS);
    if (!relay) return go(baseUrl);
    if (this.outside.now() >= this.relayUntil) {
      const direct = await go(baseUrl);
      if (!isCdnBlock(direct)) return direct;
      this.relayUntil = this.outside.now() + RELAY_FOR_S;
    }
    return go(relay.url, { "x-relay-key": relay.key });
  }
}
