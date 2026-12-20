import { expect, it } from "vitest";
import { call } from "../../test/support/worker";

it("lets one address send thirty reports a minute, enough for a building behind one router", async () => {
  const send = () => call("/api/_client", {
    method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.4" },
    body: JSON.stringify({ build: "b1", events: [{ k: "first", t: 1 }] }),
  }).then((r) => r.status);
  const statuses = [];
  for (let i = 0; i < 31; i++) statuses.push(await send());
  expect(statuses).toEqual([...Array<number>(30).fill(204), 429]);
});
