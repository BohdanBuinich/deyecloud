import { alarmTone } from "../../domain/alerts";
import { useI18n } from "../../i18n/useI18n";

const SECTIONS = ["overview", "phases", "battery", "trends", "log"] as const;
export type InverterSection = (typeof SECTIONS)[number];

export function InverterNavigation({
  section,
  select,
  alertCount,
  fault,
  panelId,
}: {
  section: InverterSection;
  select: (section: InverterSection) => void;
  alertCount: number;
  fault: boolean;
  panelId: string;
}) {
  const { t: msg } = useI18n();
  return (
    <nav className="segmented is-sections" aria-label={msg("inverter.navigation")}>
      {SECTIONS.map((id) => {
        const alerts = id === "overview" ? alertCount : 0;
        return (
          <button
            key={id}
            id={`${panelId}-${id}`}
            type="button"
            aria-current={section === id ? "true" : undefined}
            aria-controls={panelId}
            onClick={() => select(id)}
          >
            {msg(`common.${id}`)}
            {alerts > 0 && (
              <>
                <span className="segmented-count" data-tone={alarmTone(fault)} aria-hidden="true">
                  {alerts}
                </span>
                <span className="sr">
                  {msg("alarm.activeCountPrefix")}
                  {alerts}
                </span>
              </>
            )}
          </button>
        );
      })}
    </nav>
  );
}
