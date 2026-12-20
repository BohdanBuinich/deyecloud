/* The answer first: is there power, since when, and how long the battery lasts. */
import type { ComponentChildren } from "preact";
import { useId } from "preact/hooks";
import type { NowState } from "../../domain/now";
import { dayOf, hhmm } from "../../domain/format";
import { useI18n } from "../../i18n/Locale";
import { Icon, type IconName } from "../../ui/Icon";
import { Skeleton } from "../../ui/States";
import { BatteryForecast, Fact } from "./BatteryForecast";

function ChargeRing({ soc, caption, dim }: { soc: number | null; caption: string; dim?: boolean }) {
  const { t: msg } = useI18n();
  const R = 52, C = 2 * Math.PI * R;
  const pct = soc == null ? null : Math.round(soc);
  return (
    <div className={`ring${dim ? " is-dim" : ""}`} role="img" aria-label={pct == null ? msg("now.unknownCharge") : msg("now.charge", { charge: pct })}>
      <svg viewBox="0 0 124 124" aria-hidden="true">
        <circle className="ring-track" cx="62" cy="62" r={R} />
        {pct != null && pct > 0 && <circle className="ring-fill" cx="62" cy="62" r={R} stroke-dasharray={`${(C * pct) / 100} ${C}`} />}
      </svg>
      <div className="ring-label" aria-hidden="true">
        <strong className={`num${pct != null && pct >= 100 ? " is-3" : ""}`}>{pct != null ? <>{pct}<small>%</small></> : "—"}</strong>
        <span>{caption}</span>
      </div>
    </div>
  );
}

/** Why there is nothing to show yet: still connecting, or no answer at all. */
export type Pending = "connecting" | "offline" | null;

function Hero({ tone, icon, title, subtitle, busy, children }: {
  tone: NowState["tone"]; icon: IconName; title: string; subtitle?: ComponentChildren;
  busy?: boolean; children: ComponentChildren;
}) {
  const id = useId();
  return (
    <section className="hero" data-tone={tone} aria-labelledby={id} aria-busy={busy}>
      <header className="hero-head">
        <span className="hero-icon"><Icon name={icon} /></span>
        <div>
          <h2 className="hero-title" id={id}>{title}</h2>
          {subtitle && <p className="hero-sub">{subtitle}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}

export function StatusHero({ s, now, pending, onRetry }: { s: NowState; now: number; pending: Pending; onRetry: () => void }) {
  const { t: msg, format: { whenText, dur } } = useI18n();
  if (s.kind === "empty") {
    const offline = pending === "offline";
    const [title, sub] = offline ? ["now.offline", "now.serverUnavailable"] as const
      : pending === "connecting" ? ["now.connecting", "now.connectingSub"] as const
      : ["now.waiting", "now.firstReading"] as const;
    return (
      <Hero tone="stale" icon={offline ? "offline" : "clock"} title={msg(title)} subtitle={msg(sub)} busy={!offline}>
        {offline
          ? <p className="hero-note"><button type="button" className="btn-link" onClick={onRetry}><Icon name="refresh" />{msg("now.retryNow")}</button></p>
          : <Skeleton height={124} />}
      </Hero>
    );
  }

  const at = s.observedAt != null ? hhmm(s.observedAt) : "—";
  if (s.kind === "stale") {
    return (
      <Hero tone="stale" icon="offline" title={msg("now.offline")} subtitle={<>{msg("now.lastPrefix")}<b>{at}</b></>}>
        <div className="hero-body">
          <ChargeRing soc={s.soc} caption={msg("common.atTime", { time: at })} dim />
          <Fact label={msg("now.currentGrid")} value={msg("now.unknown")} note={s.gridOn == null ? undefined : msg(s.gridOn ? "now.gridWasOn" : "now.gridWasOff", { time: at })} />
        </div>
        <p className="hero-note"><Icon name="refresh" /><span>{msg("now.retryWhenInverterOnline")}</span></p>
      </Hero>
    );
  }

  const title = s.gridOn == null ? "now.unknownGrid" : s.gridOn ? "now.gridOn" : "now.gridOff";
  const subtitle = s.since == null ? undefined : msg("now.since", {
    time: whenText(s.since, dayOf(now)), duration: dur((now - s.since) / 60),
  });
  return (
    <Hero tone={s.tone} icon={s.gridOn === false ? "pylonOff" : "pylon"} title={msg(title)} subtitle={subtitle}>
      <div className="hero-body">
        <ChargeRing soc={s.soc} caption={msg("chart.charge")} />
        <BatteryForecast status={s} now={now} />
      </div>
      {s.tone === "low" && (
        <p className="hero-note" role="alert"><Icon name="alert" /><span><b>{msg("now.lowCharge")}</b> {s.forecast.empty && !s.forecast.empty.from.beyond ? msg("now.lowChargeEta", { duration: dur(s.forecast.empty.from.hours * 60) }) : msg("now.saveEnergy")}</span></p>
      )}
    </Hero>
  );
}
