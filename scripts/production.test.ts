import { describe, expect, it } from "vitest";
import { parseProduction } from "./production.ts";

describe("parseProduction", () => {
  const valid = [
    "DEYE_APP_ID=a",
    "DEYE_EMAIL=e",
    "DEYE_APP_SECRET=s",
    "DEYE_PASSWORD=p",
    "DEYE_STATION_ID=42",
    "APP_PIN=123456",
    `SESSION_SECRET=${"x".repeat(32)}`,
    "WORKER_URL=https://station.example/",
  ].join("\n");

  it("returns the secrets and the dashboard, without a bot when Telegram is not set", () => {
    const out = parseProduction(valid);
    expect(out.origin.href).toBe("https://station.example/");
    expect(out.telegram).toBeNull();
    expect(out.secrets.DEYE_STATION_ID).toBe("42");
  });

  it("names what is missing or wrong", () => {
    expect(() => parseProduction(valid.replace("APP_PIN=123456", "APP_PIN=12"))).toThrow(/APP_PIN/);
    expect(() => parseProduction(valid.replace("DEYE_APP_ID=a", "DEYE_APP_ID=your_app_id_here"))).toThrow(
      /DEYE_APP_ID/,
    );
    expect(() => parseProduction(valid.replace("https://station.example/", "http://station.example/"))).toThrow(
      /WORKER_URL/,
    );
  });

  it("builds the bot's addresses from the dashboard's", () => {
    const bot = parseProduction(
      `${valid}\nTELEGRAM_BUILDING_BOT_TOKEN=1:abc\nTELEGRAM_BUILDING_WEBHOOK_SECRET=hook`,
    ).telegram;
    expect(bot?.webhook.href).toBe("https://station.example/api/telegram/building");
    expect(bot?.statistics.href).toBe("https://station.example/");
    expect(() => parseProduction(`${valid}\nTELEGRAM_BUILDING_BOT_TOKEN=1:abc`)).toThrow(/WEBHOOK_SECRET/);
  });
});
