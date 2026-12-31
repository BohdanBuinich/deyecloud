/* What the building bot says. Ukrainian, MarkdownV2. */
import type { BuildingStatus } from "../../shared/buildingStatus";
import { HOUR_MIN, MINUTE_S } from "../../shared/durations";
import { KYIV } from "../../shared/siteTime";

const copy = {
  battery: "Заряд акумулятора",
  reportedCharge: "Останній відомий заряд",
  unknownCharge: "Даних про заряд немає",
  charging: "Заряджається",
  discharging: "Розряджається",
  stale: "Дані застаріли",
  unavailable: "Актуальні дані недоступні",
};

const percent = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 });
const kilowatts = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 });
const kyivTime = new Intl.DateTimeFormat("uk-UA", {
  timeZone: KYIV,
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** When something happened, in Kyiv: "19 Dec, 18:30". */
export const timeText = (at: number) => kyivTime.format(at * 1000);

export const markdown = { parse_mode: "MarkdownV2" } as const;
const escapeMarkdown = (text: string) => text.replace(/[\\_*[\]()~`>#+=|{}.!-]/g, "\\$&");
const inKyiv = (what: string, at: number) => `${what} · ${timeText(at)} за Києвом`;
const measuredAt = (at: number) => inKyiv("Вимірювання Deye", at);
const lastData = (since: number) => inKyiv("Останні дані", since);

/** Every message of the bot: a bold title, the text, and in italics when it is from. */
function message(title: string, text: string, footer?: string): string {
  const parts = [`*${escapeMarkdown(title)}*`, escapeMarkdown(text)];
  if (footer) parts.push(`_${escapeMarkdown(footer)}_`);
  return parts.join("\n\n");
}

export const privateActions = { status: "building:status", battery: "building:battery" } as const;
export type TelegramView = keyof typeof privateActions;

function chargeLine(status: BuildingStatus) {
  if (status.charge == null) return copy.unknownCharge;
  const label = status.freshness === "stale" ? copy.reportedCharge : copy.battery;
  return `${label} · ${percent.format(status.charge)}%`;
}

export function groupChargePopup(status: BuildingStatus | null): string {
  if (status?.observedAt == null) return copy.unavailable;
  const lines = [chargeLine(status)];
  if (status.freshness === "stale") lines.push(copy.stale);
  if (status.flow) lines.push(copy[status.flow]);
  lines.push(measuredAt(status.observedAt));
  return lines.join("\n");
}

export function privateStatusMessage(view: TelegramView, status: BuildingStatus | null): string {
  const title = view === "status" ? "⚡ Резервне живлення будинку" : "🔋 Акумулятор будинку";
  if (status?.observedAt == null) return message(title, copy.unavailable);
  const lines = [chargeLine(status)];
  if (status.freshness === "stale") lines.unshift(`🕒 ${copy.stale}`);
  if (status.freshness === "current" && view === "status") {
    lines.unshift(
      status.gridOn == null
        ? "⚪ Стан мережі невідомий"
        : status.gridOn
          ? "🟢 Мережеве живлення є"
          : "🟠 Мережевого живлення немає",
    );
  }
  if (status.flow) lines.push(copy[status.flow]);
  if (view === "status" && status.loadW != null) {
    lines.push(`Навантаження · ${kilowatts.format(status.loadW / 1000)} кВт`);
  }
  return message(title, lines.join("\n"), measuredAt(status.observedAt));
}

export function privateKeyboard(view: TelegramView, statisticsUrl: string) {
  const button = (text: string, v: TelegramView) => ({
    text,
    callback_data: privateActions[v],
    ...(view === v && { style: "primary" }),
  });
  return {
    inline_keyboard: [
      [button("⚡ Живлення", "status"), button("🔋 Акумулятор", "battery")],
      [
        { text: "↻ Оновити", callback_data: privateActions[view] },
        { text: "📊 Статистика", url: statisticsUrl },
      ],
    ],
  };
}

export function lowBatteryAlert(charge: number, lowSoc: number, at: number): string {
  const detail = `Заряд акумулятора · ${percent.format(charge)}%\nПоріг сповіщення · ${lowSoc}%`;
  return message("🪫 Низький заряд акумулятора", detail, measuredAt(at));
}

/** `name` is empty when Deye names no fault. */
export const faultAlert = (name: string, start: number): string =>
  message("🚨 Аварія інвертора", name || "Дані Deye", inKyiv("Початок", start));

const duration = (seconds: number) => {
  const m = Math.max(1, Math.round(seconds / MINUTE_S)),
    h = Math.floor(m / HOUR_MIN);
  return h ? `${h} год ${m % HOUR_MIN} хв` : `${m} хв`;
};

/** To the operator: collection stopped. `until` is when Deye logins resume, for a login hold. */
export function collectionAlert(cause: "deye" | "login", since: number, detail: string | null, until?: number): string {
  const what =
    cause === "login"
      ? `Deye не приймає вхід${detail ? `: ${detail}` : ""}.${until ? ` Наступна спроба · ${timeText(until)}.` : ""}`
      : `Deye не відповідає${detail ? `: ${detail}` : ""}.`;
  return message("⚠️ Дані не збираються", what.slice(0, 400), lastData(since));
}

/** To the operator: Deye answers, but the readings stopped changing. */
export const frozenAlert = (since: number): string =>
  message(
    "⚠️ Дані Deye не оновлюються",
    "Deye відповідає, але нових вимірювань немає: інвертор або логер, можливо, без зв’язку.",
    lastData(since),
  );

/** To the operator: a reported problem is over. */
export function recoveredAlert(kind: "collection" | "frozen", since: number, now: number): string {
  const what = kind === "collection" ? "Збір даних відновлено" : "Дані Deye знову оновлюються";
  return message(`✅ ${what}`, `Перерва · ${duration(now - since)}`);
}

/** Their own Telegram ID, and whether alerts go to it. */
export const identityMessage = (id: number, getsAlerts: boolean): string =>
  `*Ваш Telegram ID*\n\`${id}\`\n\n${getsAlerts ? "Аварійні сповіщення ввімкнено" : "Аварійні сповіщення вимкнено"}`;
