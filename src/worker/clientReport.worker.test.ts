import { expect, it } from "vitest";
import { call } from "../../test/support/worker";

/** The statuses of one report more than allowed, sent from one address. */
async function send31(address: string): Promise<number[]> {
  const statuses = [];
  for (let i = 0; i < 31; i++) {
    const res = await call("/api/_client", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": address },
      body: JSON.stringify({ build: "b1", events: [{ k: "first", t: 1 }] }),
    });
    statuses.push(res.status);
  }
  return statuses;
}

const minute = () => Math.floor(Date.now() / 60_000);

it("lets one address send thirty reports a minute, enough for a building behind one router", async () => {
  // The count starts again with every clock minute: a run that meets one is repeated.
  const started = minute();
  let statuses = await send31("198.51.100.4");
  if (minute() !== started) statuses = await send31("198.51.100.5");
  expect(statuses).toEqual([...Array<number>(30).fill(204), 429]);
});
