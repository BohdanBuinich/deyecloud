/* The answer first: is there power, since when, and how long the battery lasts. A reading
   that is not current is always dated, and never worded as if it were. */
import { dayOf, minutesUntil } from "../../domain/format";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import type { Contact } from "../../state/link";
import { Icon } from "../../ui/Icon";
import { RetryButton } from "../../ui/States";
import { BatteryForecast } from "./BatteryForecast";
import { ChargeRing, Fact, Hero, HeroPlaceholder } from "./Hero";

interface Shown { s: NowState; now: number }

const gridIcon = (s: NowState) => (s.gridOn === false ? "pylonOff" : "pylon");

function useWhen({ s, now }: Shown): string {
  const { format: { whenText } } = useI18n();
  return s.observedAt == null ? "—" : whenText(s.observedAt, dayOf(now));
}

/** What was last known, while the page asks for news. */
function CheckingHero({ s, now }: Shown) {
  const { t: msg, format: { dur } } = useI18n();
  const time = useWhen({ s, now });
  return (
    <Hero tone="stale" icon={gridIcon(s)} title={msg(s.gridOn == null ? "now.wasUnknown" : s.gridOn ? "now.wasOn" : "now.wasOff")}
      subtitle={msg("common.updating", { time })}>
      <div className="hero-body">
        <ChargeRing soc={s.soc} old />
        {s.observedAt != null && <Fact label={msg("now.lastData")} value={`${dur((now - s.observedAt) / 60)}${msg("app.ago")}`} />}
      </div>
    </Hero>
  );
}

/** The inverter has stopped reporting. */
function StaleHero({ s, now }: Shown) {
  const { t: msg } = useI18n();
  const time = useWhen({ s, now });
  return (
    <Hero tone="stale" icon="offline" title={msg("now.offline")} subtitle={<>{msg("now.lastPrefix")}<b>{time}</b></>}>
      <div className="hero-body">
        <ChargeRing soc={s.soc} old />
        <Fact label={msg("now.currentGrid")} value={msg("now.unknown")} note={s.gridOn == null ? undefined : msg(s.gridOn ? "now.gridWasOn" : "now.gridWasOff")} />
      </div>
      <p className="hero-note"><Icon name="refresh" /><span>{msg("now.retryWhenInverterOnline")}</span></p>
    </Hero>
  );
}

function LiveHero({ s, now }: Shown) {
  const { t: msg, format: { whenText, dur } } = useI18n();
  const soonest = s.forecast.empty?.from;
  return (
    <Hero tone={s.tone} icon={gridIcon(s)} title={msg(s.gridOn == null ? "now.unknownGrid" : s.gridOn ? "now.gridOn" : "now.gridOff")}
      subtitle={s.since == null ? undefined : msg("now.since", { time: whenText(s.since, dayOf(now)), duration: dur((now - s.since) / 60) })}>
      <div className="hero-body">
        <ChargeRing soc={s.soc} />
        <BatteryForecast status={s} now={now} />
      </div>
      {s.tone === "low" && (
        <p className="hero-note" role="alert"><Icon name="alert" /><span><b>{msg("now.lowCharge")}</b> {soonest != null ? msg("now.lowChargeEta", { duration: dur(minutesUntil(soonest, now)) }) : msg("now.saveEnergy")}</span></p>
      )}
    </Hero>
  );
}

export function StatusHero({ s, now, contact, onRetry }: Shown & { contact: Contact; onRetry: () => Promise<unknown> }) {
  const { t: msg } = useI18n();
  switch (s.kind) {
    case "live": return <LiveHero s={s} now={now} />;
    case "stale": return contact === "checking" ? <CheckingHero s={s} now={now} /> : <StaleHero s={s} now={now} />;
    case "empty": switch (contact) {
      case "checking": return <HeroPlaceholder />;
      case "ok": return <Hero tone="stale" icon="clock" title={msg("now.waiting")} subtitle={msg("now.firstReading")} />;
      case "lost": return (
        <Hero tone="stale" icon="offline" title={msg("now.offline")} subtitle={msg("now.serverUnavailable")}>
          <p className="hero-note"><RetryButton label={msg("now.retryNow")} retry={onRetry} /></p>
        </Hero>
      );
    }
  }
}
