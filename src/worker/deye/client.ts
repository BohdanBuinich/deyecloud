/* The Deye Open API as the station uses it: one call that answers in the documented shape
   or throws (errors.ts). */
import * as v from "valibot";
import { unixNow } from "../../shared/durations";
import type { Sql } from "../station/storage/sql";
import { tokenDoubt, type Answer } from "./answer";
import { DeyeRefusal } from "./errors";
import { DeyeLogin, type LoginConfig } from "./login";
import { DeyeTransport, type Outside, type TransportConfig } from "./transport";

export interface DeyeConfig extends TransportConfig, LoginConfig {
  stationId: number;
}

const world: Outside = { fetch, now: unixNow };

export class Deye {
  readonly stationId: number;
  readonly login: DeyeLogin;
  private readonly transport: DeyeTransport;

  constructor(cfg: DeyeConfig, sql: Sql, outside: Outside = world) {
    this.stationId = cfg.stationId;
    this.transport = new DeyeTransport(cfg, sql, outside);
    this.login = new DeyeLogin(cfg, sql, this.transport, outside.now);
  }

  get requests(): number {
    return this.transport.requests;
  }

  /** Asks `path` and reads the answer by `schema`. */
  async call<const S extends v.GenericSchema>(path: string, payload: object, schema: S): Promise<v.InferOutput<S>> {
    const answer = await this.ask(path, payload);
    this.login.recordSuccess();
    const parsed = v.safeParse(schema, answer);
    if (!parsed.success)
      throw new Error(`Deye ${path} answered without ${v.getDotPath(parsed.issues[0]) ?? "an object"}`);
    return parsed.output;
  }

  /** One request, and a second one with a new token when the first was refused for its token. */
  private async ask(path: string, payload: object): Promise<Answer> {
    const token = await this.login.token();
    try {
      return await this.transport.post(path, payload, { token });
    } catch (error) {
      const doubt = error instanceof DeyeRefusal && tokenDoubt(error);
      const fresh = doubt && (await this.login.replace(token, doubt));
      if (!fresh) throw error;
      return this.askAgain(path, payload, fresh);
    }
  }

  private async askAgain(path: string, payload: object, token: string): Promise<Answer> {
    try {
      return await this.transport.post(path, payload, { token });
    } catch (error) {
      if (error instanceof DeyeRefusal && tokenDoubt(error))
        this.login.recordFailure(`token refreshed but still rejected: ${error.reason}`);
      throw error;
    }
  }
}
