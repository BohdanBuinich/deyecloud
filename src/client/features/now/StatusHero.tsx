/* The answer first: is there power, since when, and how long the battery lasts. A reading
   that is not current is always dated, and never worded as if it were. */
import { MINUTE_S } from "../../../shared/durations";
import { dayOf, minutesUntil, valueText } from "../../domain/format";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import type { Contact } from "../../live/link";
import { RetryButton } from "../../ui/States";
import { BatteryForecast } from "./BatteryForecast";
import { ChargeRing, Fact, Hero, HeroPlaceholder } from "./Hero";

interface Shown {
  s: NowState;
  now: number;
}

const gridIcon = (s: NowState) => (s.gridOn === false ? "pylonOff" : "pylon");

/** A time in the card's one-line subtitle: the clock, after a short date on any other day. */
function useWhen(now: number): (ts: number | null) => string {
  const {
    format: { whenShort },
  } = useI18n();
  const today = dayOf(now);
  return (ts) => valueText(ts, (at) => whenShort(at, today));
}

/** What was last known, while the page asks for news. */
function CheckingHero({ s, now }: Shown) {
  const {
    t: msg,
    format: { dur },
  } = useI18n();
  const when = useWhen(now);
  return (
    <Hero
      tone="stale"
      icon={gridIcon(s)}
      title={msg(s.gridOn == null ? "now.wasUnknown" : s.gridOn ? "now.wasOn" : "now.wasOff")}
      subtitle={msg("common.updating", { time: when(s.observedAt) })}
    >
      <div className="hero-body">
        <ChargeRing soc={s.soc} old />
        {s.observedAt != null && (
          <Fact label={msg("now.lastData")} value={`${dur((now - s.observedAt) / MINUTE_S)}${msg("app.ago")}`} />
        )}
      </div>
    </Hero>
  );
}

/** The inverter has stopped reporting. */
function StaleHero({ s, now }: Shown) {
  const { t: msg } = useI18n();
  const when = useWhen(now);
  return (
    <Hero
      tone="stale"
      icon="offline"
      title={msg("now.offline")}
      subtitle={
        <>
          {msg("now.lastPrefix")}
          <b>{when(s.observedAt)}</b>
        </>
      }
    >
      <div className="hero-body">
        <ChargeRing soc={s.soc} old />
        <Fact
          label={msg("now.currentGrid")}
          value={msg("now.unknown")}
          note={s.gridOn == null ? undefined : msg(s.gridOn ? "now.gridWasOn" : "now.gridWasOff")}
        />
      </div>
    </Hero>
  );
}

function LiveHero({ s, now }: Shown) {
  const {
    t: msg,
    format: { dur },
  } = useI18n();
  const when = useWhen(now);
  const low = s.tone === "low",
    soonest = s.forecast.empty?.from;
  return (
    <Hero
      tone={s.tone}
      icon={gridIcon(s)}
      title={msg(s.gridOn == null ? "now.unknownGrid" : s.gridOn ? "now.gridOn" : "now.gridOff")}
      subtitle={
        s.since == null ? (
          <>
            {msg("now.lastPrefix")}
            {when(s.observedAt)}
          </>
        ) : (
          msg("now.since", { time: when(s.since), duration: dur((now - s.since) / MINUTE_S) })
        )
      }
    >
      <div className="hero-body">
        <ChargeRing soc={s.soc} low={low} />
        <BatteryForecast status={s} now={now} />
      </div>
      {low && (
        <p className="sr" role="alert">
          {msg("now.lowCharge")}{" "}
          {soonest != null
            ? msg("now.lowChargeEta", { duration: dur(minutesUntil(soonest, now)) })
            : msg("now.saveEnergy")}
        </p>
      )}
    </Hero>
  );
}

export function StatusHero({
  s,
  now,
  contact,
  onRetry,
}: Shown & { contact: Contact; onRetry: () => Promise<unknown> }) {
  const { t: msg } = useI18n();
  switch (s.kind) {
    case "live":
      return <LiveHero s={s} now={now} />;
    case "stale":
      return contact === "checking" ? <CheckingHero s={s} now={now} /> : <StaleHero s={s} now={now} />;
    case "empty":
      switch (contact) {
        case "checking":
          return <HeroPlaceholder />;
        case "ok":
          return <Hero tone="stale" icon="clock" title={msg("now.waiting")} subtitle={msg("now.firstReading")} />;
        case "lost":
          return (
            <Hero tone="stale" icon="offline" title={msg("now.offline")} subtitle={msg("now.serverUnavailable")}>
              <div>
                <RetryButton label={msg("now.retryNow")} retry={onRetry} />
              </div>
            </Hero>
          );
      }
  }
}
