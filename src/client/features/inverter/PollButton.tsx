/* The server limits manual collection to one request per minute. */
import { useState } from "preact/hooks";
import { postPoll } from "../../api/endpoints";
import { retryAfterOf } from "../../api/http";
import { hhmm } from "../../domain/format";
import { useI18n } from "../../i18n/useI18n";
import { useCountdown } from "../../hooks/useCountdown";
import { Icon } from "../../ui/Icon";
import { toast } from "../../ui/Toast";

export function PollButton({ onPolled }: { onPolled?: () => void }) {
  const { t: msg } = useI18n();
  const [busy, setBusy] = useState(false);
  const [until, setUntil] = useState(0);
  const left = useCountdown(until);

  const poll = async () => {
    setBusy(true);
    try {
      const r = await postPoll();
      if (!r.ok) {
        setUntil(Date.now() + r.retryAfter * 1000);
        toast("poll.wait", { tone: "low" });
        return;
      }
      setUntil(Date.now() + 60_000);
      if (r.observedAt != null) toast("poll.lastReading", { values: { time: hhmm(r.observedAt) } });
      else toast("poll.noReading");
      onPolled?.();
    } catch (e) {
      const wait = retryAfterOf(e);
      if (wait) setUntil(Date.now() + wait * 1000);
      toast(wait ? "poll.wait" : "poll.failed", { tone: "low" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" className="btn is-quiet inverter-poll" disabled={busy || left > 0}
      aria-label={busy ? msg("poll.loading") : left ? msg("poll.cooldown", { seconds: left }) : msg("poll.action")}
      onClick={() => void poll()}>
      {busy ? <><span className="spinner" aria-hidden="true" />{msg("poll.loading")}</>
        : left ? <><Icon name="clock" />{msg("poll.cooldown", { seconds: left })}</>
        : <><Icon name="refresh" /><span className="poll-label-wide">{msg("poll.action")}</span><span className="poll-label-compact">{msg("poll.actionCompact")}</span></>}
    </button>
  );
}
