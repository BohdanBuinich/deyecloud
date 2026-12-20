import { useI18n } from "../../i18n/Locale";
/* The answer first: is there power, since when, and how long the battery lasts. */
import type { NowState } from "../../domain/now";
import { hhmm } from "../../domain/format";
import { Icon, type IconName } from "../../ui/Icon";
import { Skeleton } from "../../ui/States";

function ChargeRing({ soc, caption, dim }: { soc: number | null; caption: string; dim?: boolean }) {
  const { t: msg } = useI18n();
  const R = 52, C = 2 * Math.PI * R;
  const pct = soc == null ? null : Math.round(soc);
  return (
    <div className={`ring${dim ? " is-dim" : ""}`} role="img" aria-label={pct == null ? msg("now.unknownCharge") : msg("now.charge", { charge: pct })}>
      <svg viewBox="0 0 124 124" aria-hidden="true">
        <circle className="ring-track" cx="62" cy="62" r={R} />
        {pct != null && <circle className="ring-fill" cx="62" cy="62" r={R} stroke-dasharray={`${(C * pct) / 100} ${C}`} />}
      </svg>
      <div className="ring-label" aria-hidden="true">
        <strong className={`num${pct != null && pct >= 100 ? " is-3" : ""}`}>{pct != null ? <>{pct}<small>%</small></> : "—"}</strong>
        <span>{caption}</span>
      </div>
    </div>
  );
}

/** The forecast column: a label, one big value, one line of context. */
function Fact({ icon, label, value, note }: { icon?: IconName; label: string; value: string; note?: string }) {
  return (
    <div className="fact">
      <p className="fact-label">{icon && <Icon name={icon} />}{label}</p>
      <p className="fact-value num">{value}</p>
      {note && <p className="fact-note">{note}</p>}
    </div>
  );
}

const ABOUT = "≈\u00a0";
/** Past this many hours a clock time is ambiguous. */
const LONG_H = 18;

function ForecastFact({ s }: { s: NowState }) {
  const { t: msg, format: { dur, kwText } } = useI18n();
  const f = s.forecast;
  if (s.gridOn === false) {
    if (f.empty) {
      const { from, to } = f.empty;
      // Past the horizon there is no honest number, only "longer than".
      if (to.beyond) return <Fact icon="battery" label={msg("now.lastsFor")} value={msg("now.moreThan", { duration: dur(from.hours * 60) })}
        note={msg("now.downToCutoff", { cutoff: s.cutoffSoc })} />;
      if (to.hours > LONG_H) {
        // A clock time a day or more away reads as today: give hours instead.
        const [a, b] = [Math.round(from.hours), Math.round(to.hours)];
        return <Fact icon="battery" label={msg("now.lastsFor")} value={`${ABOUT}${a === b ? msg("now.hours", { hours: b }) : msg("now.hoursRange", { from: a, to: b })}`}
          note={msg("now.downToCutoff", { cutoff: s.cutoffSoc })} />;
      }
      // Within a quarter of an hour the range says nothing more than one time.
      const one = to.at - from.at < 15 * 60;
      return <Fact icon="battery" label={msg("now.estimatedUntil")}
        value={one ? `${ABOUT}${hhmm(from.at)}` : `${ABOUT}${hhmm(from.at)}–${hhmm(to.at)}`}
        note={one ? msg("now.untilCutoff", { duration: dur(from.hours * 60), cutoff: s.cutoffSoc })
          : msg("now.untilCutoffRange", { from: dur(from.hours * 60), to: dur(to.hours * 60), cutoff: s.cutoffSoc })} />;
    }
    return <Fact icon="battery" label={msg("flow.fromBattery")} value={s.battW != null && s.battW > 30 ? kwText(s.battW) : "—"} note={msg("now.noEstimate")} />;
  }
  const reserve = f.reserve && (f.reserve.beyond ? msg("now.moreThan", { duration: dur(f.reserve.hours * 60) }) : `${ABOUT}${dur(f.reserve.hours * 60)}`);
  if (f.full) return <Fact icon="up" label={msg("now.fullAt")} value={`${ABOUT}${hhmm(f.full.at)}`} note={reserve ? msg("now.reserveEstimate", { duration: reserve }) : undefined} />;
  if (reserve) return <Fact icon="battery" label={msg("now.reserve")} value={reserve} note={msg("now.atCurrentUsage")} />;
  return <Fact icon="battery" label={msg("common.battery")} value={s.soc != null && s.soc >= 99 ? msg("now.full") : msg("now.standby")} />;
}

/** Why there is nothing to show yet: still connecting, or no answer at all. */
export type Pending = "connecting" | "offline" | null;

export function StatusHero({ s, now, pending, onRetry }: { s: NowState; now: number; pending: Pending; onRetry: () => void }) {
  const { t: msg, format: { whenText, dur } } = useI18n();
  if (s.kind === "empty") {
    const offline = pending === "offline";
    const [title, sub] = offline ? ["now.offline", "now.serverUnavailable"] as const
      : pending === "connecting" ? ["now.connecting", "now.connectingSub"] as const
      : ["now.waiting", "now.firstReading"] as const;
    return (
      <section className="hero" data-tone="stale" aria-labelledby="hero-title" aria-busy={!offline}>
        <div className="hero-head">
          <span className="hero-icon"><Icon name={offline ? "offline" : "clock"} /></span>
          <div>
            <h2 className="hero-title" id="hero-title">{msg(title)}</h2>
            <p className="hero-sub">{msg(sub)}</p>
          </div>
        </div>
        {offline
          ? <p className="hero-note"><button type="button" className="btn-link" onClick={onRetry}><Icon name="refresh" />{msg("now.retryNow")}</button></p>
          : <Skeleton height={124} />}
      </section>
    );
  }

  const at = s.observedAt != null ? hhmm(s.observedAt) : "—";
  if (s.kind === "stale") {
    return (
      <section className="hero" data-tone="stale" aria-labelledby="hero-title">
        <div className="hero-head">
          <span className="hero-icon"><Icon name="offline" /></span>
          <div>
            <h2 className="hero-title" id="hero-title">{msg("now.offline")}</h2>
            <p className="hero-sub">{msg("now.lastPrefix")}<b>{at}</b></p>
          </div>
        </div>
        <div className="hero-body">
          <ChargeRing soc={s.soc} caption={msg("common.atTime", { time: at })} dim />
          <Fact label={msg("now.currentGrid")} value={msg("now.unknown")} note={s.gridOn == null ? undefined : msg(s.gridOn ? "now.gridWasOn" : "now.gridWasOff", { time: at })} />
        </div>
        <p className="hero-note"><Icon name="refresh" /><span>{msg("now.retryWhenInverterOnline")}</span></p>
      </section>
    );
  }

  const off = s.gridOn === false;
  return (
    <section className="hero" data-tone={s.tone} aria-labelledby="hero-title">
      <div className="hero-head">
        <span className="hero-icon"><Icon name={off ? "pylonOff" : "pylon"} /></span>
        <div>
          <p className="sr">{msg("now.buildingStatus")}</p>
          <h2 className="hero-title" id="hero-title">{s.gridOn == null ? msg("now.unknownGrid") : off ? msg("now.gridOff") : msg("now.gridOn")}</h2>
          {s.since != null && <p className="hero-sub">{msg("now.since", { time: whenText(s.since), duration: dur((now - s.since) / 60) })}</p>}
        </div>
      </div>
      <div className="hero-body">
        <ChargeRing soc={s.soc} caption={msg("chart.charge")} />
        <ForecastFact s={s} />
      </div>
      {s.tone === "low" && (
        <p className="hero-note" role="alert"><Icon name="alert" /><span><b>{msg("now.lowCharge")}</b> {s.forecast.empty && !s.forecast.empty.from.beyond ? msg("now.lowChargeEta", { approx: ABOUT, time: hhmm(s.forecast.empty.from.at) }) : msg("now.saveEnergy")}</span></p>
      )}
    </section>
  );
}
