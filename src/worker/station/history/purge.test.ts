import { describe, expect, it } from "vitest";
import { sampleOnMains as sample, station as freshStation } from "../../../../test/support/sql";
import { KYIV, dayBounds } from "../../../shared/siteTime";
import { dayGrid } from "../grid/spans";
import { purge } from "./purge";
import { importRows } from "./transfer";

const [DAY_START] = dayBounds("2026-12-10", KYIV);

describe("purge", () => {
  it("counts in a dry run and deletes with grid state rebuilt when confirmed", () => {
    const sql = freshStation();
    importRows(
      sql,
      "samples",
      [sample(DAY_START), sample(DAY_START + 60, 0), sample(DAY_START + 120)],
      KYIV,
      DAY_START + 150,
    );
    expect(purge(sql, DAY_START + 30, DAY_START + 90, KYIV, DAY_START + 150, { confirm: false })).toMatchObject({
      dryRun: true,
      samples: 1,
    });
    expect(sql.one("SELECT COUNT(*) AS n FROM samples")).toEqual({ n: 3 });
    purge(sql, DAY_START + 30, DAY_START + 90, KYIV, DAY_START + 150, { confirm: true });
    expect(dayGrid(sql, "2026-12-10", KYIV)).toEqual([{ from: DAY_START, to: DAY_START + 150, on: true }]);
  });
});
