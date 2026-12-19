import { formatNumber } from "../lib/locale";
import { selfConsumptionCopy } from "../locales/selfConsumption";
import type { Latest } from "../lib/api";
import { cardP } from "../lib/ui";

/** One slice of a stacked bar. */
interface Seg {
  label: string;
  color: string;
  value: number;
}

const clamp0 = (n: number): number => (n > 0 ? n : 0);
const pctOf = (value: number, total: number): number =>
  total > 0 ? (value / total) * 100 : 0;

/** A labeled group: title + total + stacked bar + legend. */
function BarGroup({ title, total, segs }: { title: string; total: number; segs: Seg[] }) {
  const hasData = total > 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[15px] font-semibold text-title">{title}</span>
        <span className="text-[16px] font-extrabold tabnum text-title">
          {formatNumber(total, 1)} <span className="text-[12px] font-semibold text-body">{selfConsumptionCopy.energyUnit}</span>
        </span>
      </div>

      {/* stacked bar */}
      <div
        className="mt-2 flex h-3 w-full overflow-hidden rounded-full"
        style={{ background: "#eeeeee" }}
        role="img"
        aria-label={title}
      >
        {hasData &&
          segs.map((s, i) => {
            const w = pctOf(s.value, total);
            if (w <= 0) return null;
            return (
              <span
                key={i}
                className="h-full first:rounded-l-full last:rounded-r-full"
                style={{
                  width: `${w}%`,
                  background: s.color,
                  marginLeft: i === 0 ? 0 : 1,
                }}
              />
            );
          })}
      </div>

      {/* legend */}
      {hasData ? (
        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5">
          {segs.map((s, i) => (
            <span key={i} className="flex items-center gap-1.5 text-[12px] text-body">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: s.color }}
              />
              <span>{s.label}</span>
              <span className="tabnum text-title">
                {pctOf(s.value, total).toFixed(0)}% · {formatNumber(s.value, 1)}{" " + selfConsumptionCopy.energyUnit}</span>
            </span>
          ))}
        </div>
      ) : (
        <div className="mt-2 text-[13px] text-body">—</div>
      )}
    </div>
  );
}

export function SelfConsumption({ latest }: { latest: Latest }) {
  const { genToday, useToday, buyToday, sellToday, chargeToday, dischargeToday } = latest;

  const useSegs: Seg[] = [
    { label: selfConsumptionCopy.fromSolar, color: "#f5a623", value: clamp0(useToday - buyToday - dischargeToday) },
    { label: selfConsumptionCopy.fromBattery, color: "#18a673", value: clamp0(dischargeToday) },
    { label: selfConsumptionCopy.fromGrid, color: "#8b5cf6", value: clamp0(buyToday) },
  ];

  const genSegs: Seg[] = [
    { label: selfConsumptionCopy.onSite, color: "#0d4add", value: clamp0(genToday - chargeToday - sellToday) },
    { label: selfConsumptionCopy.toBattery, color: "#18a673", value: clamp0(chargeToday) },
    { label: selfConsumptionCopy.toGrid, color: "#8b5cf6", value: clamp0(sellToday) },
  ];

  return (
    <div className={cardP}>
      <h2 className="text-[18px] font-bold text-title">{selfConsumptionCopy.title}</h2>

      <div className="mt-4 space-y-5">
        <BarGroup title={selfConsumptionCopy.consumption} total={clamp0(useToday)} segs={useSegs} />
        <BarGroup title={selfConsumptionCopy.generation} total={clamp0(genToday)} segs={genSegs} />
      </div>
    </div>
  );
}
