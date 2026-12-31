/* Where the power comes from right now: mains and battery into the inverter, the
   inverter into the building. A moving dash shows each live flow; its speed follows
   the power. Each number appears once: a source's power on its wire, the building's
   load under the building. Every number is also said in text for screen readers. */
import { batteryFlow, FLOW_W } from "../../../shared/power";
import { share } from "../../domain/format";
import type { NowState } from "../../domain/now";
import type { MessageId } from "../../i18n/catalog";
import { useI18n } from "../../i18n/useI18n";
import type { Contact } from "../../live/link";
import { Card } from "../../ui/Card";
import { Icon, SvgBattery, SvgIcon, type IconName } from "../../ui/Icon";
import { Bone, Placeholder } from "../../ui/Placeholder";

type FlowTone = "ok" | "batt" | "low";
const speed = (w: number) => `${Math.max(0.45, 1.5 - (Math.abs(w) / 1000) * 0.22).toFixed(2)}s`;

function Wire({ d, w, tone }: { d: string; w: number; tone: FlowTone }) {
  const on = Math.abs(w) > FLOW_W;
  return (
    <g className="wire" data-tone={tone} data-on={on}>
      <path className="wire-track" d={d} />
      {on && <path className="wire-flow" d={d} style={{ "--dur": speed(w) }} />}
    </g>
  );
}

/** `charge`, 0…1, draws the battery filled to it. */
function Node({
  x,
  y,
  r,
  icon,
  charge,
  on,
  tone,
  label,
  sub,
}: {
  x: number;
  y: number;
  r: number;
  icon: IconName;
  charge?: number;
  on: boolean;
  tone: FlowTone;
  label: string;
  sub?: string;
}) {
  return (
    <g className="node" data-tone={tone} data-on={on}>
      <circle className="node-disc" cx={x} cy={y} r={r} />
      {charge == null ? (
        <SvgIcon name={icon} x={x} y={y} size={r * 1.12} />
      ) : (
        <SvgBattery charge={charge} x={x} y={y} size={r * 1.12} />
      )}
      <text className="node-label" x={x} y={y + r + 17}>
        {label}
      </text>
      {sub && (
        <text className="node-sub" x={x} y={y + r + 32}>
          {sub}
        </text>
      )}
    </g>
  );
}

function Amount({ x, y, w, tone }: { x: number; y: number; w: number; tone: FlowTone }) {
  const {
    t: msg,
    format: { kw },
  } = useI18n();
  return (
    <text className="amount" data-tone={tone} x={x} y={y}>
      {kw.format(Math.abs(w) / 1000)}
      {msg("flow.kwSuffix")}
    </text>
  );
}

function liveCaption(gridOn: NowState["gridOn"], importing: boolean, flow: ReturnType<typeof batteryFlow>): MessageId {
  if (gridOn == null) return "flow.unknownGrid";
  if (!gridOn) return flow === "discharging" ? "flow.onBattery" : "flow.gridUnavailable";
  if (flow === "charging") return importing ? "flow.charging" : "flow.batteryCharging";
  if (flow === "discharging") return importing ? "flow.mixed" : "flow.batteryDischarging";
  return importing ? "flow.onGrid" : "flow.noGridPower";
}

export function PowerFlow({ s, contact }: { s: NowState; contact: Contact }) {
  const {
    t: msg,
    format: { kwText },
  } = useI18n();
  const live = s.kind === "live";
  const fault = live && s.alarms.fault;
  const gridW = s.gridOn === false ? 0 : Math.max(0, s.gridW ?? 0);
  const battW = s.battW ?? 0,
    loadW = s.loadW;
  const flow = batteryFlow(battW),
    importing = gridW > FLOW_W;
  const charging = flow === "charging",
    battOn = flow !== "idle";
  const battTone: FlowTone = charging ? "ok" : s.tone === "low" ? "low" : "batt";
  const homeTone: FlowTone = s.gridOn === false ? battTone : "ok";

  const caption = live
    ? fault
      ? "flow.inverterFault"
      : liveCaption(s.gridOn, importing, flow)
    : contact === "lost"
      ? "now.serverUnavailable"
      : "flow.noReadings";
  const spoken = [
    importing ? msg("flow.gridPower", { power: kwText(gridW) }) : "",
    battOn ? `${charging ? msg("flow.toBattery") : msg("flow.fromBattery")} ${kwText(Math.abs(battW))}.` : "",
    loadW != null ? msg("flow.buildingLoad", { power: kwText(loadW) }) : "",
  ]
    .filter(Boolean)
    .join(" ");

  // They meet at the inverter: a live wire lies over an idle one.
  const grid = <Wire d="M74 42 C116 42 110 92 138 92" w={gridW} tone="ok" />;
  const battery = (
    <Wire
      d={charging ? "M138 92 C110 92 116 142 74 142" : "M74 142 C116 142 110 92 138 92"}
      w={battW}
      tone={battTone}
    />
  );

  return (
    <Card title={msg("flow.title")} className="flow" labelId="flow-title">
      <svg className="flow-diagram" viewBox="0 0 320 204" aria-hidden="true">
        {importing ? (
          <>
            {battery}
            {grid}
          </>
        ) : (
          <>
            {grid}
            {battery}
          </>
        )}
        <Wire d="M182 92 H236" w={loadW ?? 0} tone={homeTone} />
        <circle className="hub" cx="160" cy="92" r="22" />
        <SvgIcon name="inverterUnit" x={160} y={92} size={28} />
        <Node
          x={48}
          y={42}
          r={26}
          icon={live && s.gridOn === false ? "pylonOff" : "pylon"}
          on={importing}
          tone="ok"
          label={msg("common.grid")}
          sub={live && s.gridOn === false ? msg("flow.noVoltage") : undefined}
        />
        <Node
          x={48}
          y={142}
          r={26}
          icon="battery"
          charge={live && s.soc != null ? share(s.soc, 100) : undefined}
          on={battOn}
          tone={battTone}
          label={msg("common.battery")}
          sub={live && s.soc != null ? `${Math.round(s.soc)}%` : undefined}
        />
        <Node
          x={270}
          y={92}
          r={34}
          icon="building"
          on={(loadW ?? 0) > FLOW_W}
          tone={homeTone}
          label={msg("flow.building")}
        />
        {importing && <Amount x={114} y={30} w={gridW} tone="ok" />}
        {battOn && <Amount x={114} y={164} w={battW} tone={battTone} />}
        {loadW != null && <Amount x={270} y={161} w={loadW} tone={homeTone} />}
      </svg>
      <div className="flow-caption" data-tone={fault ? "low" : undefined}>
        {fault && <Icon name="alert" />}
        {!live && contact === "checking" ? (
          <Placeholder silent>
            <Bone width="70%" height="1lh" />
          </Placeholder>
        ) : (
          <p>{msg(caption)}</p>
        )}
      </div>
      {live && <p className="sr">{spoken}</p>}
    </Card>
  );
}
