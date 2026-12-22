import { useI18n } from "../../i18n/useI18n";
import { Icon, type IconName } from "../../ui/Icon";

const SECTIONS = [
  { id: "overview", icon: "now" },
  { id: "phases", icon: "phases" },
  { id: "battery", icon: "battery" },
  { id: "trends", icon: "trend" },
  { id: "log", icon: "journal" },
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
