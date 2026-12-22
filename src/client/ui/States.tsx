/* Loading, failure and empty states, the same everywhere. */
import type { ComponentChildren } from "preact";
import { useI18n } from "../i18n/useI18n";
import { Icon, type IconName } from "./Icon";

/** A placeholder block while data loads. */
export function Skeleton({ height = 180 }: { height?: number }) {
  const { t: msg } = useI18n();
  return <div className="skeleton" style={{ blockSize: `${height}px` }} aria-label={msg("common.loading")} role="progressbar" />;
}

export function LoadingCard({ height }: { height?: number }) {
  return <section className="card"><Skeleton height={height} /></section>;
}

/** Could not load: what happened and a retry. */
export function Failed({ text, retry }: { text?: string; retry: () => unknown }) {
  const { t: msg } = useI18n();
  return (
    <div className="state">
      <Icon name="offline" />
      <p>{text ?? msg("common.loadFailed")}</p>
      <button type="button" className="btn-link" onClick={() => { void retry(); }}><Icon name="refresh" />{msg("common.retry")}</button>
    </div>
  );
}

export function FailedCard(props: { text?: string; retry: () => unknown }) {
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
