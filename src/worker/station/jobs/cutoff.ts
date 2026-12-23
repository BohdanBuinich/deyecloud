/* Once a day: the charge the inverter shuts down at, from Deye's battery settings. Deye
   refuses them to accounts without control permission; the last level known is then kept. */
import { DAY_S, HOUR_S } from "../../../shared/durations";
import { DeyeRefusal } from "../../deye/errors";
import { shutdownCharge } from "../../deye/inverter";
import type { Sql } from "../storage/sql";
import { readJob } from "./store";
import type { Job } from "./types";

export const cutoffJob: Job<number | null> = {
  name: "cutoff",
  initial: null,
  async run({ deye, now, sn }, before) {
    if (!sn) return { state: before, next: now + HOUR_S };
    const state = await shutdownCharge(deye, sn).catch((error: unknown) => {
      if (!(error instanceof DeyeRefusal)) throw error; // Deye could not answer: the runner tries again soon
      console.warn("Battery settings unavailable", error.message);
      return before;
    });
    return { state, next: now + DAY_S };
  },
};

/** The level Deye last gave, if any. */
export const readDeyeCutoff = (sql: Sql): number | null => readJob<number>(sql, cutoffJob.name)?.state ?? null;
