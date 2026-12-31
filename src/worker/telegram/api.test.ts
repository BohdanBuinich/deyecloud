import { bodyOf, urlOf } from "../../../test/support/fetch";
import { describe, expect, it, vi } from "vitest";
import { telegram, TelegramError } from "./api";

describe("telegram", () => {
  it("posts JSON to the bot method and returns the result", async () => {
    const f = vi.fn<typeof fetch>(async () => Response.json({ ok: true, result: { message_id: 5 } }));
    const result = await telegram("1:T", f)("sendMessage", { chat_id: 1, text: "x" });
    expect(result).toEqual({ message_id: 5 });
    expect(urlOf(f.mock.calls[0][0])).toBe("https://api.telegram.org/bot1:T/sendMessage");
    expect(JSON.parse(bodyOf(f.mock.calls[0][1]))).toEqual({ chat_id: 1, text: "x" });
  });

  it("throws the error code, description and retry interval", async () => {
    const f = (async () =>
      Response.json(
        { ok: false, error_code: 429, description: "Too Many Requests", parameters: { retry_after: 7 } },
        { status: 429 },
      )) as typeof fetch;
    const error = await telegram("1:T", f)("sendMessage", {}).catch((e) => e);
    expect(error).toBeInstanceOf(TelegramError);
    expect(error).toMatchObject({ code: 429, description: "Too Many Requests", retryAfter: 7 });
  });
});
