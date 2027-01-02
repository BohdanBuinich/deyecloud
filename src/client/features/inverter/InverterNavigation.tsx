import { SECTIONS, type InverterSection } from "../../app/route";
import { alarmTone } from "../../domain/alerts";
import { useI18n } from "../../i18n/useI18n";
import { Link } from "../../ui/Link";

export function InverterNavigation({
  section,
  alertCount,
  fault,
  panelId,
}: {
  section: InverterSection;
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
          <Link
            key={id}
            id={`${panelId}-${id}`}
            to={{ tab: "inverter", section: id }}
            stays
            aria-current={section === id ? "page" : undefined}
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
          </Link>
        );
      })}
    </nav>
  );
}
