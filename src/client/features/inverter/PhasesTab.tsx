import { useI18n } from "../../i18n/Locale";
/* Інвертор → Фази: grid, load and inverter output per phase. A phase bar shows the
   size of its power against the largest phase of the same table; a negative power
   (energy flowing the other way) is drawn in the battery colour and labelled. */
import type { InverterModel, Phase } from "../../domain/inverter";
import { share } from "../../domain/format";
import { Card } from "../../ui/Card";
import { Empty } from "../../ui/States";

type Col = "v" | "a" | "w";
const HEAD = { v: "common.voltage", a: "common.current", w: "common.power" } as const;

function PhaseTable({ title, phases, cols, foot, reverseLabel }: { title: string; phases: Phase[]; cols: Col[]; foot?: string; reverseLabel?: string }) {
  const { t: msg, format: { axisN, kw, k1 } } = useI18n();
  const cell = (p: Phase, c: Col) => {
    const x = p[c];
    if (x == null) return "—";
    return c === "v" ? msg("phase.voltageValue", { value: axisN.format(x) })
      : c === "a" ? `${k1.format(x)}\u00a0${msg("unit.a")}` : `${kw.format(x / 1000)}\u00a0${msg("unit.kw")}`;
  };
  const visible = cols.filter((c) => phases.some((p) => p[c] != null));
  const max = Math.max(...phases.map((p) => Math.abs(p.w ?? 0)));
  const reversed = phases.some((p) => (p.w ?? 0) < 0);
  return (
    <Card title={title}>
      <table className="phases">
        <thead><tr><th scope="col"><span className="sr">{msg("phase.phase")}</span></th>{visible.map((c) => <th key={c} scope="col">{msg(HEAD[c])}</th>)}{max > 0 && <th className="phase-bar" aria-hidden="true" />}</tr></thead>
        <tbody>
          {phases.map((p) => (
            <tr key={p.name} data-reverse={(p.w ?? 0) < 0}>
              <th scope="row">{p.name}</th>
              {visible.map((c) => <td key={c} className={c === "w" ? "num is-power" : "num"}>{cell(p, c)}</td>)}
              {max > 0 && <td className="phase-bar" aria-hidden="true"><i style={{ inlineSize: `${share(Math.abs(p.w ?? 0), max) * 100}%` }} /></td>}
            </tr>
          ))}
        </tbody>
      </table>
      {(foot || (reversed && reverseLabel)) && <p className="foot">{[reversed ? reverseLabel : null, foot].filter(Boolean).join(" · ")}</p>}
    </Card>
  );
}

export function PhasesTab({ m }: { m: InverterModel }) {
  const { t: msg, format: { k2, k1, kw } } = useI18n();
  if (!m.live) return <Card><Empty icon="offline">{msg("phase.stale")}</Empty></Card>;
  const has = (ps: Phase[]) => ps.some((p) => p.v != null || p.a != null || p.w != null);
  const g = m.grid, l = m.load;
  return (
    <>
      {has(g.phases) && (
        <PhaseTable title={msg("common.grid")} phases={g.phases} cols={["v", "a", "w"]} reverseLabel={msg("phase.reverseGrid")}
          foot={[g.on == null ? msg("phase.noVoltage") : g.on === false ? msg("inverter.gridUnavailable") : g.hz != null && g.hz > 0 ? msg("phase.frequency", { value: k2.format(g.hz) }) : null,
            g.importToday != null ? msg("phase.importToday", { energy: k1.format(g.importToday) }) : null].filter(Boolean).join(" · ")} />
      )}
      {has(l.phases) && (
        <PhaseTable title={msg("common.load")} phases={l.phases} cols={["v", "w"]}
          foot={[l.totalW != null ? msg("phase.total", { power: kw.format(l.totalW / 1000) }) : null, l.imbalancePct != null ? msg("phase.imbalance", { share: l.imbalancePct }) : null].filter(Boolean).join(" · ")} />
      )}
      {has(m.output.phases) && (
        <PhaseTable title={msg("phase.output")} phases={m.output.phases} cols={["v", "a", "w"]} reverseLabel={msg("phase.reverseOutput")}
          foot={m.output.totalW != null ? msg("phase.total", { power: kw.format(m.output.totalW / 1000) }) : undefined} />
      )}
      {!has(g.phases) && !has(l.phases) && !has(m.output.phases) && <Card><Empty icon="offline">{msg("phase.noReadings")}</Empty></Card>}
    </>
  );
}
