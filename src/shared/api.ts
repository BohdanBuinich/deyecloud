/* The addresses and headers the page, the Worker, the scripts and the browser tests share.
   Imports nothing: the scripts load it in Node. */
export const API_ROOT = "/api/";

/** Every endpoint. An underscore marks one for operators and tools, not for the page's screens. */
export const API = {
  live: "/api/live",
  status: "/api/status",
  history: "/api/history",
  ping: "/api/ping",
  login: "/api/login",
  device: "/api/device",
  deviceHistory: "/api/device/history",
  batteryHealth: "/api/battery/health",
  events: "/api/events",
  settings: "/api/settings",
  telegram: "/api/telegram/building",
  clientReport: "/api/_client",
  health: "/api/_health",
  backfill: "/api/_backfill",
  refreshMonth: "/api/_refresh_month",
  purge: "/api/_purge",
  export: "/api/_export",
  import: "/api/_import",
  logoutAll: "/api/_logout_all",
} as const;

/** Names the server's build in every answer. */
export const BUILD_HEADER = "X-App-Build";
/** Proves that an update comes from Telegram. */
export const WEBHOOK_SECRET_HEADER = "X-Telegram-Bot-Api-Secret-Token";
