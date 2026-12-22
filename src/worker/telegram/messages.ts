/* What the building bot says. Ukrainian, MarkdownV2. */
import { getBuildingStatus, type BuildingStatus } from "../../shared/buildingStatus";
import type { Reading } from "../../shared/contract";
import { gridOn } from "../../shared/power";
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
const kyivTime = new Intl.DateTimeFormat("uk-UA", { timeZone: KYIV, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** When something happened, in Kyiv: "19 Dec, 18:30". */
export const timeText = (at: number) => kyivTime.format(at * 1000);

export const markdown = { parse_mode: "MarkdownV2" } as const;
const escapeMarkdown = (text: string) => text.replace(/[\\_*[\]()~`>#+=|{}.!-]/g, "\\$&");
const measuredAt = (at: number) => `Вимірювання Deye · ${timeText(at)} за Києвом`;

export const privateActions = { status: "building:status", battery: "building:battery" } as const;
export type TelegramView = keyof typeof privateActions;
export type TelegramStatus = BuildingStatus & { grid: boolean | null };

export function telegramStatus(reading: Reading | null, now: number): TelegramStatus {
  const status = getBuildingStatus(reading, now);
  const grid = reading && status.freshness === "current"
    ? gridOn({ grid_v: reading.gridV, grid_power: reading.gridPower, batt_power: reading.battPower })
    : null;
  return { ...status, grid };
}

function chargeLine(status: TelegramStatus) {
  if (status.charge == null) return copy.unknownCharge;
  const label = status.freshness === "stale" ? copy.reportedCharge : copy.battery;
  return `${label} · ${percent.format(status.charge)}%`;
}

export function groupChargePopup(status: TelegramStatus | null): string {
  if (status?.observedAt == null) return copy.unavailable;
  const lines = [chargeLine(status)];
  if (status.freshness === "stale") lines.push(copy.stale);
  if (status.flow) lines.push(copy[status.flow]);
  lines.push(measuredAt(status.observedAt));
  return lines.join("\n");
}

export function privateStatusMessage(view: TelegramView, status: TelegramStatus | null): string {
  const title = view === "status" ? "⚡ Резервне живлення будинку" : "🔋 Акумулятор будинку";
  if (status?.observedAt == null) return `*${title}*\n\n${copy.unavailable}`;
  const lines = [chargeLine(status)];
  if (status.freshness === "stale") lines.unshift(`🕒 ${copy.stale}`);
  if (status.freshness === "current" && view === "status") {
    lines.unshift(status.grid == null ? "⚪ Стан мережі невідомий" : status.grid ? "🟢 Мережеве живлення є" : "🟠 Мережевого живлення немає");
  }
  if (status.flow) lines.push(copy[status.flow]);
  if (view === "status" && status.loadW != null) {
    lines.push(`Навантаження · ${kilowatts.format(status.loadW / 1000)} кВт`);
  }
  return `*${title}*\n\n${lines.map(escapeMarkdown).join("\n")}\n\n_${escapeMarkdown(measuredAt(status.observedAt))}_`;
}

export function privateKeyboard(view: TelegramView, statisticsUrl: string) {
  const button = (text: string, v: TelegramView) => ({ text, callback_data: privateActions[v], ...(view === v && { style: "primary" }) });
  return { inline_keyboard: [
    [button("⚡ Живлення", "status"), button("🔋 Акумулятор", "battery")],
    [{ text: "↻ Оновити", callback_data: privateActions[view] }, { text: "📊 Статистика", url: statisticsUrl }],
  ] };
}

export function lowBatteryAlert(charge: number, lowSoc: number, at: number): string {
  const detail = `Заряд акумулятора · ${percent.format(charge)}%\nПоріг сповіщення · ${lowSoc}%`;
  return `*🪫 Низький заряд акумулятора*\n\n${escapeMarkdown(detail)}\n\n_${escapeMarkdown(measuredAt(at))}_`;
}

/** `name` is empty when Deye names no fault. */
export function faultAlert(name: string, start: number): string {
  const time = `Початок · ${timeText(start)} за Києвом`;
  return `*🚨 Аварія інвертора*\n\n${escapeMarkdown(name || "Дані Deye")}\n\n_${escapeMarkdown(time)}_`;
}

const duration = (seconds: number) => {
  const m = Math.max(1, Math.round(seconds / 60)), h = Math.floor(m / 60);
  return h ? `${h} год ${m % 60} хв` : `${m} хв`;
};
const lastData = (since: number) => `_${escapeMarkdown(`Останні дані · ${timeText(since)} за Києвом`)}_`;

/** To the operator: collection stopped. `until` is when Deye logins resume, for a login hold. */
export function collectionAlert(cause: "deye" | "login", since: number, detail: string | null, until?: number): string {
  const what = cause === "login"
    ? `Deye не приймає вхід${detail ? `: ${detail}` : ""}.${until ? ` Наступна спроба · ${timeText(until)}.` : ""}`
    : `Deye не відповідає${detail ? `: ${detail}` : ""}.`;
  return `*⚠️ Дані не збираються*\n\n${escapeMarkdown(what.slice(0, 400))}\n\n${lastData(since)}`;
}

/** To the operator: Deye answers, but the readings stopped changing. */
export function frozenAlert(since: number): string {
  return `*⚠️ Дані Deye не оновлюються*\n\n${escapeMarkdown("Deye відповідає, але нових вимірювань немає: інвертор або логер, можливо, без зв’язку.")}\n\n${lastData(since)}`;
}

/** To the operator: a reported problem is over. */
export function recoveredAlert(kind: "collection" | "frozen", since: number, now: number): string {
  const what = kind === "collection" ? "Збір даних відновлено" : "Дані Deye знову оновлюються";
  return `*✅ ${escapeMarkdown(what)}*\n\n${escapeMarkdown(`Перерва · ${duration(now - since)}`)}`;
}

/** Their own Telegram ID, and whether alerts go to it. */
export const identityMessage = (id: number, getsAlerts: boolean): string =>
  `*Ваш Telegram ID*\n\`${id}\`\n\n${getsAlerts ? "Аварійні сповіщення ввімкнено" : "Аварійні сповіщення вимкнено"}`;
