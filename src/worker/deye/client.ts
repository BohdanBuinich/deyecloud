/* The Deye Open API as the station uses it: one call that answers or throws. */
import type { Sql } from "../station/storage/sql";
import { DeyeRefusal, refusal, tokenVerdict, type Envelope } from "./envelope";
import { DeyeAuthHold, DeyeLogin, type LoginConfig } from "./login";
import { DeyeTransport, type Outside, type TransportConfig } from "./transport";

export interface DeyeConfig extends TransportConfig, LoginConfig { stationId: number }

const world: Outside = { fetch, now: () => Math.floor(Date.now() / 1000) };

export class Deye {
  readonly stationId: number;
  readonly login: DeyeLogin;
  private readonly transport: DeyeTransport;

  constructor(cfg: DeyeConfig, sql: Sql, outside: Outside = world) {
    this.stationId = cfg.stationId;
    this.transport = new DeyeTransport(cfg, outside);
    this.login = new DeyeLogin(cfg, sql, this.transport, outside.now);
  }

  /** Deye's successful answer. Throws a `DeyeRefusal` for any other, a `DeyeAuthHold` while
   *  logins are on hold, and a `DeyeNonJsonError` for something that is not an answer. */
  async call(path: string, payload: object): Promise<Envelope> {
    const token = await this.login.token();
    let answer = await this.transport.post(path, payload, { token });
    const verdict = tokenVerdict(answer);
    if (verdict !== "fine") answer = await this.retry(path, payload, token, verdict === "bad") ?? answer;
    const reason = refusal(answer);
    if (reason) throw new DeyeRefusal(path, reason);
    this.login.recordSuccess();
    return answer;
  }

  /** The answer to the same call with a new token; null when no login is allowed now. */
  private async retry(path: string, payload: object, rejected: string, certain: boolean): Promise<Envelope | null> {
    let token: string;
    try { token = await this.login.replace(rejected, certain); }
    catch (error) { if (error instanceof DeyeAuthHold) return null; throw error; }
    const answer = await this.transport.post(path, payload, { token });
    if (tokenVerdict(answer) !== "fine" && token !== rejected) this.login.recordFailure(`token refreshed but still rejected: ${refusal(answer) ?? ""}`);
    return answer;
  }
}
