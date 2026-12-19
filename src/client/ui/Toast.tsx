import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { useI18n, type MessageValues } from "../i18n/Locale";
import type { MessageId } from "../i18n/catalog";
import { Icon } from "./Icon";

type Tone = "ok" | "low";
interface ToastOptions { tone?: Tone; values?: MessageValues }
interface Message extends ToastOptions { key: MessageId; id: number }
interface ToastApi { show: (key: MessageId, options?: ToastOptions) => void; current: Message | null }

const Ctx = createContext<ToastApi>({ show: () => {}, current: null });
const SHOW_MS = 2600;

export const useToast = () => useContext(Ctx).show;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Message | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback((key: MessageId, options?: ToastOptions) => {
    clearTimeout(timer.current);
    setCurrent({ key, tone: options?.tone ?? "ok", values: options?.values, id: Date.now() });
    timer.current = setTimeout(() => setCurrent(null), SHOW_MS);
  }, []);
  const value = useMemo(() => ({ show, current }), [show, current]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The live region. Always in the DOM so screen readers hear every message. */
export function ToastRegion() {
  const { t: msg } = useI18n();
  const t = useContext(Ctx).current;
  return (
    <div className="toast-region" role="status" aria-live="polite">
      {t && <p key={t.id} className="toast" data-tone={t.tone}><Icon name={t.tone === "low" ? "alert" : "check"} />{msg(t.key, t.values)}</p>}
    </div>
  );
}
