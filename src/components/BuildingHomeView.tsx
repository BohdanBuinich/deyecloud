import { useEffect, useState } from "react";
import { formatBuildingCharge, formatBuildingTime, getBuildingStatus, type BuildingReading } from "../lib/buildingStatus";
import { cardP, h2Mid } from "../lib/ui";
import { buildingCopy as copy } from "../locales/building";

const watts = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
const kilowatts = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 });

export function BuildingHomeView({ latest, offline, loading = false, onDevice }: {
  latest: BuildingReading | null;
  offline: boolean;
  loading?: boolean;
  onDevice?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 30_000);
    return () => clearInterval(timer);
  }, []);

  if (loading && !offline) {
    return <section className={cardP} aria-busy="true"><h2 className="text-[18px] font-bold text-title">{copy.battery}</h2><p className="mt-3 text-body" role="status">{copy.loading}</p></section>;
  }

  const status = getBuildingStatus(latest, now);
  const current = status.freshness === "current" && !offline;
  const heading = status.charge != null && !current ? copy.reportedCharge : copy.battery;
  const notice = current ? null : status.freshness === "stale" ? copy.stale : copy.unavailable;
  const load = current && status.loadW != null
    ? status.loadW < 1000 ? `${watts.format(status.loadW)} Вт` : `${kilowatts.format(status.loadW / 1000)} кВт`
    : null;

  return (
    <>
      <section className={cardP} aria-labelledby="battery-heading">
        <h2 id="battery-heading" className="text-[18px] font-bold text-title">{heading}</h2>
        {status.charge == null
          ? <p className="mt-3 text-[17px] font-semibold text-body">{copy.unknownCharge}</p>
          : <p className="mt-2 tabnum text-[52px] font-extrabold leading-none text-title">{formatBuildingCharge(status.charge)}<span className="ml-1 text-[26px]">%</span></p>}
        {notice && <p className="mt-2 text-[15px] font-bold text-body" role="status">{notice}</p>}
        {current && status.flow && <p className="mt-2 text-[16px] font-semibold text-body">{copy[status.flow]}</p>}
        {status.observedAt != null && <p className="mt-3 text-[13.5px] text-body">{copy.observation(formatBuildingTime(status.observedAt))}</p>}
      </section>

      {load != null && (
        <section className="mt-4" aria-labelledby="load-heading">
          <div className={cardP}>
            <h2 id="load-heading" className="text-[15px] font-semibold text-body">{copy.load}</h2>
            <p className="mt-1 tabnum text-[27px] font-bold leading-tight text-title">{load}</p>
          </div>
        </section>
      )}
      {latest && onDevice && <button type="button" onClick={onDevice} className={`${h2Mid} min-h-11 py-2 font-bold text-use`}>{copy.details}</button>}
    </>
  );
}
