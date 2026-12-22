/* How old the reading on screen is; a press asks for a newer one. */
import { useState } from "preact/hooks";
import { loadCurrent } from "../../app/update";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import { station } from "../../state/station";
import { toast } from "../../ui/Toast";

const RESULT = { new: "app.refreshed", same: "app.noNewReadings", failed: "app.offlineToast" } as const;

export function Freshness({ state, now, offline }: { state: NowState; now: number; offline: boolean }) {
  const { t: msg, format: { dur } } = useI18n();
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    if (refreshing) return;
    if (station.conn.value === "outdated") return loadCurrent();
    setRefreshing(true);
    const result = await station.refresh().finally(() => setRefreshing(false));
    toast(RESULT[result], { tone: result === "failed" ? "low" : "ok" });
  }

  const minutes = state.observedAt == null ? null : Math.max(0, Math.round((now - state.observedAt) / 60));
  if (minutes == null && !refreshing) return null;
  const old = state.kind === "stale" || offline;
  const isNow = minutes != null && minutes <= 1 && !old;
  const age = refreshing || minutes == null ? msg("app.refreshing")
    : old ? dur(minutes) : isNow ? msg("app.justNow") : msg("app.minutesShort", { minutes });
  const suffix = refreshing || isNow ? "" : msg("app.ago");
  return (
    <button type="button" className="fresh" data-old={old} aria-label={msg("app.refreshA11y", { age, suffix })} onClick={() => void refresh()}>
      {refreshing ? <span className="spinner" aria-hidden="true" /> : <span className="fresh-dot" aria-hidden="true" />}
      <span>{age}<span className="fresh-suffix">{suffix}</span></span>
    </button>
  );
}
