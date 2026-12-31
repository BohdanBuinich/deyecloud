import { share } from "../../domain/format";
import type { InverterModel, Phase } from "../../domain/inverter";
import { useI18n } from "../../i18n/useI18n";
import { Card } from "../../ui/Card";
import { Empty } from "../../ui/States";

type Column = "v" | "a" | "w";
const HEADINGS = { v: "common.voltage", a: "common.current", w: "common.power" } as const;
const ALL_COLUMNS: Column[] = ["v", "a", "w"];

function PhaseTable({
  title,
  phases,
  columns = ALL_COLUMNS,
  notes,
  reverseLabel,
  className,
}: {
  title: string;
  phases: Phase[];
  columns?: Column[];
  notes: (string | null)[];
  reverseLabel?: string;
  className?: string;
}) {
  const {
    t: msg,
    format: { axisN, kw, k1 },
  } = useI18n();
  const visibleColumns = columns.filter((column) => phases.some((phase) => phase[column] != null));
  const peak = Math.max(0, ...phases.map(({ w }) => Math.abs(w ?? 0)));
  const footnotes = [...notes, phases.some(({ w }) => w != null && w < 0) ? reverseLabel : null].filter(Boolean);
  const format = {
    v: (value: number) => msg("phase.voltageValue", { value: axisN.format(value) }),
    a: (value: number) => `${k1.format(value)}\u00a0${msg("unit.a")}`,
    w: (value: number) => `${kw.format(value / 1000)}\u00a0${msg("unit.kw")}`,
  };

  return (
    <Card title={title} className={className}>
      <table className="phases phase-table" aria-label={title}>
        <thead>
          <tr>
            <th scope="col">{msg("phase.phase")}</th>
            {visibleColumns.map((column) => (
              <th key={column} scope="col">
                {msg(HEADINGS[column])}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {phases.map((phase) => (
            <tr key={phase.name} data-phase={phase.name} data-reverse={(phase.w ?? 0) < 0}>
              <th scope="row">
                <span className="phase-label">{phase.name}</span>
              </th>
              {visibleColumns.map((column) => {
                const value = phase[column];
                return (
                  <td key={column} className={column === "w" ? "num is-power" : "num"}>
                    {value == null ? "—" : format[column](value)}
                    {column === "w" && peak > 0 && value != null && (
                      <span className="phase-inline-bar" aria-hidden="true">
                        <i style={{ inlineSize: `${share(Math.abs(value), peak) * 100}%` }} />
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {footnotes.length > 0 && <p className="foot">{footnotes.join(" · ")}</p>}
    </Card>
  );
}

export function PhasesTab({ model, offline }: { model: InverterModel; offline: boolean }) {
  const {
    t: msg,
    format: { k2, k1, kw },
  } = useI18n();
  if (offline)
    return (
      <Card>
        <Empty icon="offline">{msg("phase.stale")}</Empty>
      </Card>
    );
  const { grid, load, output } = model;
  const hasReadings = (phases: Phase[]) => phases.some(({ v, a, w }) => v != null || a != null || w != null);
  const total = (watts: number | null) =>
    watts == null ? null : msg("phase.total", { power: kw.format(watts / 1000) });
  const gridStatus = grid.on == null ? msg("phase.noVoltage") : !grid.on ? msg("inverter.gridUnavailable") : null;
  const frequency =
    grid.on && grid.hz != null && grid.hz > 0 ? msg("phase.frequency", { value: k2.format(grid.hz) }) : null;
  const imported = grid.importToday == null ? null : msg("phase.importToday", { energy: k1.format(grid.importToday) });
  const imbalance = load.imbalancePct == null ? null : msg("phase.imbalance", { share: load.imbalancePct });

  if (![grid, load, output].some(({ phases }) => hasReadings(phases))) {
    return (
      <Card>
        <Empty icon="offline">{msg("phase.noReadings")}</Empty>
      </Card>
    );
  }

  return (
    <>
      {hasReadings(grid.phases) && (
        <PhaseTable
          title={msg("common.grid")}
          phases={grid.phases}
          notes={[gridStatus, frequency, imported]}
          reverseLabel={msg("phase.reverseGrid")}
          className="span-all"
        />
      )}
      {hasReadings(load.phases) && (
        <PhaseTable
          title={msg("common.load")}
          phases={load.phases}
          columns={["v", "w"]}
          notes={[total(load.totalW), imbalance]}
        />
      )}
      {hasReadings(output.phases) && (
        <PhaseTable
          title={msg("phase.output")}
          phases={output.phases}
          notes={[total(output.totalW)]}
          reverseLabel={msg("phase.reverseOutput")}
        />
      )}
    </>
  );
}
