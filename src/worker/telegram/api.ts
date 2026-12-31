/* The Telegram Bot API over fetch: one function per call, errors as TelegramError. */
import { fetchWithin } from "../fetchWithin";

export class TelegramError extends Error {
  constructor(
    readonly code: number,
    readonly description: string,
    readonly retryAfter: number,
  ) {
    super(`Telegram ${code}: ${description}`);
    this.name = "TelegramError";
  }
}

export type TelegramCall = (method: string, params: object) => Promise<unknown>;

const TIMEOUT_MS = 8000;

export function telegram(token: string, fetchFn: typeof fetch = fetch): TelegramCall {
  return async (method, params) => {
    const res = await fetchWithin(
      fetchFn,
      `https://api.telegram.org/bot${token}/${method}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      },
      TIMEOUT_MS,
    );
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      result?: unknown;
      error_code?: number;
      description?: string;
      parameters?: { retry_after?: number };
    } | null;
    if (!body?.ok)
      throw new TelegramError(
        body?.error_code ?? res.status,
        body?.description ?? "no answer",
        body?.parameters?.retry_after ?? 0,
      );
    return body.result;
  };
}
