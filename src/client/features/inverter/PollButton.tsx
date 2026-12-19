import { useI18n } from "../../i18n/Locale";
/* "Опитати Deye зараз": at most once a minute; the server says how long to wait. */
import { useState } from "react";
import { postPoll } from "../../api/endpoints";
import { retryAfterOf } from "../../api/http";
import { POLLED } from "../../app/building";
import { hhmm } from "../../domain/format";
import { useCountdown } from "../../ui/hooks";
import { Icon } from "../../ui/Icon";
import { useToast } from "../../ui/Toast";

export function PollButton() {
  const { t: msg } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [until, setUntil] = useState(0);
  const left = useCountdown(until);

  const poll = async () => {
    setBusy(true);
    try {
      const r = await postPoll();
      setUntil(Date.now() + (r.retryAfter || 60) * 1000);
      if (r.observedAt != null) toast("poll.lastReading", { values: { time: hhmm(r.observedAt) } });
      else toast("poll.noReading");
      window.dispatchEvent(new Event(POLLED));
    } catch (e) {
      const wait = retryAfterOf(e);
      if (wait) setUntil(Date.now() + wait * 1000);
      toast(wait ? "poll.wait" : "poll.failed", { tone: "low" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="poll span-all">
      <button type="button" className="btn" disabled={busy || left > 0} onClick={() => void poll()}>
        {busy ? <><span className="spinner" aria-hidden="true" />{msg("poll.loading")}</>
          : left ? <><Icon name="clock" />{msg("poll.cooldown", { seconds: left })}</>
          : <><Icon name="refresh" />{msg("poll.action")}</>}
      </button>
      <p className="hint">{msg("poll.limit")}</p>
    </div>
  );
}
