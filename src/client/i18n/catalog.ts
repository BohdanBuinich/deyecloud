import type { AppLocale } from "../../shared/locales/config";
import { en } from "./messages.en";
import { uk } from "./messages.uk";

export type MessageId = keyof typeof uk;

export const messages: Record<AppLocale, Record<MessageId, string>> = { uk, en };
