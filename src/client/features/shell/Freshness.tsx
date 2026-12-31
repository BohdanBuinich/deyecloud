/* The age of the last reading and a control to request a newer one. */
import { useId, useState } from "preact/hooks";
import { DAY_MIN, HOUR_MIN, MINUTE_S } from "../../../shared/durations";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import { station } from "../../live/station";
import { Icon } from "../../ui/Icon";
import { toast } from "../../ui/Toast";

const RESULT = { new: "app.refreshed", same: "app.noNewReadings", failed: "app.offlineToast" } as const;

/** Whole days or hours: enough to say how old an old reading is. */
function roundAge(minutes: number) {
  const unit = minutes >= DAY_MIN ? DAY_MIN : minutes >= HOUR_MIN ? HOUR_MIN : 1;
  return Math.floor(minutes / unit) * unit;
}

export function Freshness({ state, now, offline }: { state: NowState; now: number; offline: boolean }) {
  const {
    t: msg,
    format: { dur },
  } = useI18n();
  const [refreshing, setRefreshing] = useState(false);
  const offlineId = useId();

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    const result = await station.refresh().finally(() => setRefreshing(false));
    toast(RESULT[result], { tone: result === "failed" ? "low" : "ok" });
  }

  const minutes = state.observedAt == null ? null : Math.max(0, Math.round((now - state.observedAt) / MINUTE_S));
  if (minutes == null) return null;
  const old = state.kind === "stale" || offline;
  const isNow = minutes <= 1 && !old;
  const justNow = msg("app.justNow");
  const age = isNow ? justNow : dur(roundAge(minutes));
  const suffix = isNow ? "" : msg("app.ago");
  return (
    <>
      <button
        type="button"
        className="fresh"
        data-old={old}
        aria-busy={refreshing}
        aria-disabled={refreshing}
        aria-label={msg("app.refreshA11y", { age, suffix })}
        aria-describedby={offline ? offlineId : undefined}
        onClick={() => void refresh()}
      >
        <span className="fresh-mark" aria-hidden="true">
          {refreshing ? (
            <span className="spinner" />
          ) : offline ? (
            <Icon name="offline" />
          ) : (
            <span className="fresh-dot" />
          )}
        </span>
        <span className="fresh-text" data-width-label={justNow}>
          <span>
            {age}
            <span className="fresh-suffix">{suffix}</span>
          </span>
        </span>
      </button>
      {offline && (
        <span className="sr" id={offlineId}>
          {msg("app.offline")}
        </span>
      )}
    </>
  );
}
