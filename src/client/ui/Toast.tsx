/* Short confirmations ("Settings saved"): one at a time, in a live region that is
   always in the DOM so screen readers hear every message. */
import { signal } from "@preact/signals";
import { useI18n } from "../i18n/useI18n";
import type { MessageId } from "../i18n/catalog";
import { Icon } from "./Icon";

interface Message {
  key: MessageId;
  tone: "ok" | "low";
  id: number;
}

const SHOW_MS = 2600;
const current = signal<Message | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

export function toast(key: MessageId, { tone = "ok" }: Partial<Pick<Message, "tone">> = {}): void {
  clearTimeout(timer);
  current.value = { key, tone, id: Date.now() };
  timer = setTimeout(() => {
    current.value = null;
  }, SHOW_MS);
}

export function ToastRegion() {
  const { t: msg } = useI18n();
  const t = current.value;
  return (
    <div className="toast-region" role="status" aria-live="polite">
      {t && (
        <p key={t.id} className="toast" data-tone={t.tone}>
          <Icon name={t.tone === "low" ? "alert" : "check"} />
          {msg(t.key)}
        </p>
      )}
    </div>
  );
}
