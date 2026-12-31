import type { InverterModel, Reporting } from "../../domain/inverter";
import { dayOf } from "../../domain/format";
import { useI18n } from "../../i18n/useI18n";
import { Icon } from "../../ui/Icon";
import { Bone } from "../../ui/Placeholder";

/** Live readings need no time; old ones say when they were taken. */
function DeviceStatus({ at, state, now }: { at: number; state: Reporting; now: number }) {
  const {
    t: msg,
    format: { whenText },
  } = useI18n();
  const time = whenText(at, dayOf(now));
  const text = {
    live: msg("inverter.online"),
    checking: msg("common.updating", { time }),
    offline: `${msg("inverter.offline")} · ${time}`,
  }[state];
  return (
    <p className="device-status" data-tone={state === "live" ? "ok" : "stale"}>
      {text}
    </p>
  );
}

/** The device on the left, its settings on the right.
 *  `waiting`: the first snapshot is on its way, and has its place already. */
export function InverterHeader({
  model,
  state,
  waiting,
  now,
  onSettings,
}: {
  model: InverterModel | null;
  state: Reporting;
  waiting: boolean;
  now: number;
  onSettings: () => void;
}) {
  const {
    t: msg,
    format: { k0 },
  } = useI18n();
  const rating = model?.ratedW ? `${msg("inverter.ratedPower", { power: k0.format(model.ratedW / 1000) })} · ` : "";
  return (
    <header className="inverter-head">
      <span className="device-icon">
        <Icon name="inverterUnit" />
      </span>
      <div className="device">
        <h2>{model?.model ?? msg("common.inverter")}</h2>
        {model ? (
          <>
            <p>
              {rating}SN {model.sn}
            </p>
            <DeviceStatus at={model.collectedAt} state={state} now={now} />
          </>
        ) : (
          waiting && (
            <>
              <p>
                <Bone width={160} height="1lh" />
              </p>
              <p>
                <Bone width={90} height="1lh" />
              </p>
            </>
          )
        )}
      </div>
      <button
        type="button"
        className="icon-btn"
        aria-label={msg("common.settings")}
        aria-haspopup="dialog"
        onClick={onSettings}
      >
        <Icon name="sliders" />
      </button>
    </header>
  );
}
