/* The three screens. One element: a bottom tab bar on phones, a segmented control in the
   bar on wide screens (CSS decides). */
import { TABS, type Tab } from "../../app/router";
import { alarmTone } from "../../domain/alerts";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import { role } from "../../state/session";
import { Icon } from "../../ui/Icon";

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

export function Navigation({ tab, go, state }: { tab: Tab; go: (tab: Tab) => void; state: NowState }) {
  const { t: msg } = useI18n();
  const operator = role.value === "operator";
  return (
    <nav className="nav" aria-label={msg("app.navigation")}>
      {TABS.map(({ id, label, icon }) => {
        const inverter = id === "inverter";
        return (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? "page" : undefined}
            aria-label={inverter && !operator ? msg("auth.pinRequired", { tab: msg(label) }) : undefined}
            onClick={() => go(id)}
          >
            <span className="nav-icon">
              <Icon name={icon} />
              {inverter && <InverterBadge operator={operator} state={state} />}
            </span>
            <span className="nav-label">{msg(label)}</span>
          </button>
        );
      })}
    </nav>
  );
}
