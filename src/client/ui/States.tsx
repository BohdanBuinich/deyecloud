/* Failure, empty and attention states, the same everywhere. Loading is in Placeholder.tsx. */
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { useI18n } from "../i18n/useI18n";
import { Icon, type IconName } from "./Icon";

/** Tries again, and shows that it is trying until `retry` settles. */
export function RetryButton({ label, retry }: { label?: string; retry: () => Promise<unknown> }) {
  const { t: msg } = useI18n();
  const [busy, setBusy] = useState(false);
  function press() {
    if (busy) return;
    setBusy(true);
    void retry().finally(() => setBusy(false));
  }
  // Not `disabled`: that would drop the focus.
  return (
    <button type="button" className="btn-link" aria-disabled={busy} onClick={press}>
      {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="refresh" />}{label ?? msg("common.retry")}
    </button>
  );
}

/** Could not load: what happened and a retry. */
export function Failed({ text, retry }: { text?: string; retry: () => Promise<unknown> }) {
  const { t: msg } = useI18n();
  return (
    <div className="state">
      <Icon name="offline" />
      <p>{text ?? msg("common.loadFailed")}</p>
      <RetryButton retry={retry} />
    </div>
  );
}

export function FailedCard(props: { text?: string; retry: () => Promise<unknown> }) {
  return <section className="card"><Failed {...props} /></section>;
}

/** Nothing to show, and why. */
export function Empty({ icon = "clock", children }: { icon?: IconName; children: ComponentChildren }) {
  return <p className="empty"><Icon name={icon} />{children}</p>;
}

/** A line of text that needs attention, above the content. */
export function Notice({ tone = "batt", icon = "alert", children, role }: { tone?: "batt" | "low" | "stale"; icon?: IconName; children: ComponentChildren; role?: "alert" | "status" }) {
  return <p className="notice" data-tone={tone} role={role}><Icon name={icon} /><span>{children}</span></p>;
}
