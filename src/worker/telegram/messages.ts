/* What the building bot says. Ukrainian, MarkdownV2. */
import { formatBuildingCharge, formatBuildingTime, getBuildingStatus, type BuildingReading } from "../../shared/buildingStatus";
import { buildingCopy } from "../../shared/locales/building";
import { gridOn } from "../../shared/power";

export const markdown = { parse_mode: "MarkdownV2" } as const;
export const escapeMarkdown = (text: string) => text.replace(/[\\_*[\]()~`>#+=|{}.!-]/g, "\\$&");
export const telegramTime = (at: number) => buildingCopy.observation(formatBuildingTime(at));

export const privateActions = { status: "building:status", battery: "building:battery" } as const;
export type TelegramView = keyof typeof privateActions;
export type TelegramStatus = ReturnType<typeof getBuildingStatus> & { grid: boolean | null };

export function telegramStatus(reading: BuildingReading | null, now: number): TelegramStatus {
  const status = getBuildingStatus(reading, now);
  const grid = reading && status.freshness === "current"
    ? gridOn({ grid_v: reading.gridV, grid_power: reading.gridPower ?? null, batt_power: reading.battPower })
    : null;
  return { ...status, grid };
}

function chargeLine(status: TelegramStatus) {
  if (status.charge == null) return buildingCopy.unknownCharge;
  const label = status.freshness === "stale" ? buildingCopy.reportedCharge : buildingCopy.battery;
  return `${label} · ${formatBuildingCharge(status.charge)}%`;
}

export function groupChargePopup(status: TelegramStatus | null): string {
  if (status?.observedAt == null) return buildingCopy.unavailable;
  const lines = [chargeLine(status)];
  if (status.freshness === "stale") lines.push(buildingCopy.stale);
  if (status.flow) lines.push(buildingCopy[status.flow]);
  lines.push(telegramTime(status.observedAt));
  return lines.join("\n");
}

export function privateStatusMessage(view: TelegramView, status: TelegramStatus | null): string {
  const title = view === "status" ? "⚡ Резервне живлення будинку" : "🔋 Акумулятор будинку";
  if (status?.observedAt == null) return `*${title}*\n\n${buildingCopy.unavailable}`;
  const lines = [chargeLine(status)];
  if (status.freshness === "stale") lines.unshift("🕒 Дані застаріли");
  if (status.freshness === "current" && view === "status") {
    lines.unshift(status.grid == null ? "⚪ Стан мережі невідомий" : status.grid ? "🟢 Мережеве живлення є" : "🟠 Мережевого живлення немає");
  }
  if (status.flow) lines.push(buildingCopy[status.flow]);
  if (view === "status" && status.loadW != null) {
    lines.push(`Навантаження · ${new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 }).format(status.loadW / 1000)} кВт`);
  }
  return `*${title}*\n\n${lines.map(escapeMarkdown).join("\n")}\n\n_${escapeMarkdown(telegramTime(status.observedAt))}_`;
}

export function privateKeyboard(view: TelegramView, statisticsUrl: string) {
  const button = (text: string, v: TelegramView) => ({ text, callback_data: privateActions[v], ...(view === v && { style: "primary" }) });
  return { inline_keyboard: [
    [button("⚡ Живлення", "status"), button("🔋 Акумулятор", "battery")],
    [{ text: "↻ Оновити", callback_data: privateActions[view] }, { text: "📊 Статистика", url: statisticsUrl }],
  ] };
}

export function lowBatteryAlert(charge: number, lowSoc: number, at: number): string {
  const detail = `Заряд акумулятора · ${formatBuildingCharge(charge)}%\nПоріг сповіщення · ${lowSoc}%`;
  return `*🪫 Низький заряд акумулятора*\n\n${escapeMarkdown(detail)}\n\n_${escapeMarkdown(telegramTime(at))}_`;
}

export function faultAlert(name: string, start: number): string {
  const time = `Початок · ${formatBuildingTime(start)} за Києвом`;
  return `*🚨 Аварія інвертора*\n\n${escapeMarkdown(name)}\n\n_${escapeMarkdown(time)}_`;
}
