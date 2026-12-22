import type { InverterModel } from "../../domain/inverter";
import { useI18n } from "../../i18n/useI18n";
import { Icon, type IconName } from "../../ui/Icon";
import { Pill } from "../../ui/Measure";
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

export function InverterHeader({ model, onRefresh, onSettings, onLogout }: {
  model: InverterModel | null; onRefresh: () => void; onSettings: () => void; onLogout: () => void;
}) {
  const { t: msg, format: { k0, whenText } } = useI18n();
  const rating = model?.ratedW ? msg("inverter.ratedPower", { power: k0.format(model.ratedW / 1000) }) : null;
  return (
    <header className="inverter-head">
      <div className="device">
        <span className="device-icon"><Icon name="inverter" /></span>
        <div>
          <h2>{model?.model ?? msg("common.inverter")}</h2>
          {model && <span>{rating ? `${rating} · ` : ""}SN {model.sn}</span>}
        </div>
      </div>
      <div className="inverter-tools">
        {model && <Pill icon={model.live ? "check" : "offline"} tone={model.live ? "ok" : "stale"}>
          {msg(model.live ? "inverter.online" : "inverter.offline")}
          <time dateTime={new Date(model.collectedAt * 1000).toISOString()}>{whenText(model.collectedAt)}</time>
        </Pill>}
        <div className="inverter-actions">
          <PollButton onPolled={onRefresh} />
          <button type="button" className="icon-btn" aria-label={msg("common.settings")} aria-haspopup="dialog" onClick={onSettings}><Icon name="gear" /></button>
          <button type="button" className="btn-link" onClick={onLogout}><Icon name="lock" />{msg("auth.signOut")}</button>
        </div>
      </div>
    </header>
  );
}
