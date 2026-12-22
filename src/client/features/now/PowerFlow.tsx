/* Where the power comes from right now: mains and battery into the inverter, the
   inverter into the building. A moving dash shows each live flow; its speed follows
   the power. Each number appears once: a source's power on its wire, the building's
   load under the building. Every number is also said in text for screen readers. */
import { batteryFlow, FLOW_W } from "../../../shared/power";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import { Card } from "../../ui/Card";
import { Bone, Placeholder } from "../../ui/Placeholder";
import { SvgIcon, type IconName } from "../../ui/Icon";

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

function Node({ x, y, r, icon, on, tone, label, sub }: { x: number; y: number; r: number; icon: IconName; on: boolean; tone: FlowTone; label: string; sub?: string }) {
  return (
    <g className="node" data-tone={tone} data-on={on}>
      <circle className="node-disc" cx={x} cy={y} r={r} />
      <SvgIcon name={icon} x={x - r * 0.52} y={y - r * 0.52} size={r * 1.04} />
      <text className="node-label" x={x} y={y + r + 17}>{label}</text>
      {sub && <text className="node-sub" x={x} y={y + r + 32}>{sub}</text>}
    </g>
  );
}

function Amount({ x, y, w, tone }: { x: number; y: number; w: number; tone: FlowTone }) {
  const { t: msg, format: { kw } } = useI18n();
  return <text className="amount" data-tone={tone} x={x} y={y}>{kw.format(Math.abs(w) / 1000)}{msg("flow.kwSuffix")}</text>;
}

/** Without a current reading, the same diagram has no flows or numbers. */
export function PowerFlow({ s, checking }: { s: NowState; checking: boolean }) {
  const { t: msg, format: { kwText } } = useI18n();
  const live = s.kind === "live";
  const gridW = s.gridOn === false ? 0 : Math.max(0, s.gridW ?? 0);
  const battW = s.battW ?? 0, loadW = s.loadW;
  const flow = batteryFlow(battW), importing = gridW > FLOW_W;
  const charging = flow === "charging", discharging = flow === "discharging", battOn = flow !== "idle";
  const battTone: FlowTone = charging ? "ok" : s.tone === "low" ? "low" : "batt";
  const homeTone: FlowTone = s.gridOn === false ? battTone : "ok";

  const caption = s.gridOn == null ? msg("flow.unknownGrid")
    : s.gridOn === false ? discharging ? msg("flow.onBattery") : msg("flow.gridUnavailable")
    : importing ? charging ? msg("flow.charging")
      : discharging ? msg("flow.mixed") : msg("flow.onGrid")
    : charging ? msg("flow.batteryCharging") : discharging ? msg("flow.batteryDischarging") : msg("flow.noGridPower");
  const spoken = [
    importing ? msg("flow.gridPower", { power: kwText(gridW) }) : "",
    battOn ? `${charging ? msg("flow.toBattery") : msg("flow.fromBattery")} ${kwText(Math.abs(battW))}.` : "",
    loadW != null ? msg("flow.buildingLoad", { power: kwText(loadW) }) : "",
  ].filter(Boolean).join(" ");

  return (
    <Card title={msg("flow.title")} className="flow" labelId="flow-title">
      <svg className="flow-diagram" viewBox="0 0 320 204" aria-hidden="true">
        <Wire d="M74 42 C120 42 126 92 150 92" w={gridW} tone="ok" />
        <Wire d={charging ? "M150 92 C126 92 120 142 74 142" : "M74 142 C120 142 126 92 150 92"} w={battW} tone={battTone} />
        <Wire d="M174 92 H232" w={loadW ?? 0} tone={homeTone} />
        <circle className="hub" cx="162" cy="92" r="12" />
        <SvgIcon name="inverter" x={153} y={83} size={18} />
        <Node x={48} y={42} r={26} icon={live && s.gridOn === false ? "pylonOff" : "pylon"} on={importing} tone="ok" label={msg("common.grid")} sub={live && s.gridOn === false ? msg("flow.noVoltage") : undefined} />
        <Node x={48} y={142} r={26} icon={s.tone === "low" ? "batteryLow" : "battery"} on={battOn} tone={battTone} label={msg("common.battery")} sub={live && s.soc != null ? `${Math.round(s.soc)}%` : undefined} />
        <Node x={270} y={92} r={34} icon="building" on={(loadW ?? 0) > FLOW_W} tone={homeTone} label={msg("flow.building")} />
        {importing && <Amount x={114} y={30} w={gridW} tone="ok" />}
        {battOn && <Amount x={114} y={164} w={battW} tone={battTone} />}
        {loadW != null && <Amount x={270} y={161} w={loadW} tone={homeTone} />}
      </svg>
      {live ? <><p className="flow-caption">{caption}</p><p className="sr">{spoken}</p></>
        : <div className="flow-caption">{checking ? <Placeholder silent><Bone width="70%" height="1.5em" /></Placeholder> : msg("flow.noReadings")}</div>}
    </Card>
  );
}
