/* The three screens. One element: a bottom tab bar on phones, a segmented control in the
   bar on wide screens (CSS decides). */
import { readRoute, type Tab } from "../../app/route";
import { alarmTone } from "../../domain/alerts";
import type { NowState } from "../../domain/now";
import type { MessageId } from "../../i18n/catalog";
import { useI18n } from "../../i18n/useI18n";
import { role } from "../../state/session";
import { Icon } from "../../ui/Icon";
import { Link } from "../../ui/Link";

const TABS = ["now", "history", "inverter"] as const satisfies Tab[];
export const TAB_LABELS: Record<Tab, MessageId> = {
  now: "common.now",
  history: "app.history",
  inverter: "common.inverter",
};

/** On the Inverter tab: a lock for residents, the number of active alarms for the operator. */
function InverterBadge({ operator, state }: { operator: boolean; state: NowState }) {
  if (!operator)
    return (
      <span className="nav-badge" data-kind="lock">
        <Icon name="lockSolid" />
      </span>
    );
  if (state.kind !== "live" || !state.alarms.count) return null;
  return (
    <span className="nav-badge" data-tone={alarmTone(state.alarms.fault)}>
      {state.alarms.count}
    </span>
  );
}

export function Navigation({ tab, state }: { tab: Tab; state: NowState }) {
  const { t: msg } = useI18n();
  const operator = role.value === "operator";
  return (
    <nav className="nav" aria-label={msg("app.navigation")}>
      {TABS.map((id) => {
        const inverter = id === "inverter",
          label = msg(TAB_LABELS[id]);
        return (
          <Link
            key={id}
            to={readRoute(`/${id}`)}
            aria-current={tab === id ? "page" : undefined}
            aria-label={inverter && !operator ? msg("auth.pinRequired", { tab: label }) : undefined}
          >
            <span className="nav-icon">
              <Icon name={id} />
              {inverter && <InverterBadge operator={operator} state={state} />}
            </span>
            <span className="nav-label">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
