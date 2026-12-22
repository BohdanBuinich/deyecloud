import type { InverterModel, Reporting } from "../../domain/inverter";
import { dayOf } from "../../domain/format";
import { useI18n } from "../../i18n/useI18n";
import { Icon, type IconName } from "../../ui/Icon";
import { Pill } from "../../ui/Measure";
import { Bone } from "../../ui/Placeholder";
import { PollButton } from "./PollButton";

const SECTIONS = [
  { id: "overview", icon: "now" },
  { id: "phases", icon: "pylon" },
  { id: "battery", icon: "battery" },
  { id: "trends", icon: "history" },
  { id: "log", icon: "clock" },
] as const satisfies readonly { id: string; icon: IconName }[];

export type InverterSection = (typeof SECTIONS)[number]["id"];

export function InverterNavigation({ section, select, alertCount, hasFault, panelId }: {
  section: InverterSection; select: (section: InverterSection) => void;
  alertCount: number; hasFault: boolean; panelId: string;
}) {
  const { t: msg } = useI18n();
  return (
    <nav className="inverter-nav" aria-label={msg("inverter.navigation")}>
      {SECTIONS.map(({ id, icon }) => (
        <button key={id} id={`${panelId}-${id}`} type="button" aria-current={section === id ? "true" : undefined}
          aria-controls={panelId} onClick={() => select(id)}>
          <span className="inverter-nav-icon">
            <Icon name={icon} />
            {id === "overview" && alertCount > 0 && <span className="inverter-nav-count" data-tone={hasFault ? "low" : "batt"} aria-hidden="true">{alertCount}</span>}
          </span>
          <span>{msg(`common.${id}`)}</span>
          {id === "overview" && alertCount > 0 && <span className="sr">{msg("alarm.activeCountPrefix")}{alertCount}</span>}
        </button>
      ))}
    </nav>
  );
}

function ReportingPill({ at, state, now }: { at: number; state: Reporting; now: number }) {
  const { t: msg, format: { whenText } } = useI18n();
  const time = whenText(at, dayOf(now));
  if (state === "checking") return <Pill icon="refresh" tone="stale">{msg("common.updating", { time })}</Pill>;
  return (
    <Pill icon={state === "live" ? "check" : "offline"} tone={state === "live" ? "ok" : "stale"}>
      {msg(state === "live" ? "inverter.online" : "inverter.offline")}
      <time dateTime={new Date(at * 1000).toISOString()}>{time}</time>
    </Pill>
  );
}

/** `waiting`: the first snapshot is on its way, and has its place already. */
export function InverterHeader({ model, state, waiting, now, onRefresh, onSettings, onLogout }: {
  model: InverterModel | null; state: Reporting; waiting: boolean; now: number; onRefresh: () => void; onSettings: () => void; onLogout: () => void;
}) {
  const { t: msg, format: { k0 } } = useI18n();
  const rating = model?.ratedW ? msg("inverter.ratedPower", { power: k0.format(model.ratedW / 1000) }) : null;
  return (
    <header className="inverter-head">
      <div className="device">
        <span className="device-icon"><Icon name="inverter" /></span>
        <div>
          <h2>{model?.model ?? msg("common.inverter")}</h2>
          {waiting ? <span>{"\u00a0"}</span> : model && <span>{rating ? `${rating} · ` : ""}SN {model.sn}</span>}
        </div>
      </div>
      <div className="inverter-tools">
        {model ? <ReportingPill at={model.collectedAt} state={state} now={now} /> : waiting && <Bone width={150} height={26} />}
        <div className="inverter-actions">
          <PollButton onPolled={onRefresh} />
          <button type="button" className="icon-btn" aria-label={msg("common.settings")} aria-haspopup="dialog" onClick={onSettings}><Icon name="gear" /></button>
          <button type="button" className="btn-link" onClick={onLogout}><Icon name="lock" />{msg("auth.signOut")}</button>
        </div>
      </div>
    </header>
  );
}
