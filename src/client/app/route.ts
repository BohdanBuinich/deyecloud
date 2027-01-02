/* Where the reader is, kept whole in the address, so a reload, a shared link and the Back
   button all keep the place:

     /                                      the present
     /history[/<period>][/<date>]           a day, month or year; without a date, the one running now
     /inverter[/<section>]                  a section of the operator's screen
     /inverter/trends[/<metric>][/<days>]   the voltage also names its phases: /grid/1/L1-L3
     /inverter/log[/<filter>]

   An address that means nothing opens the nearest screen that does. */
import { signal } from "@preact/signals";
import { PERIODS, type Period } from "../../shared/contract";
import { PHASES, type PhaseName } from "../../shared/measures";
import { calendarDayMs } from "../../shared/siteTime";

/* The options of each part of an address; the first one opens when the part is left out. */
export const SECTIONS = ["overview", "phases", "battery", "trends", "log"] as const;
export const TREND_METRICS = ["charge", "grid", "battery", "temperature"] as const;
export const TREND_DAYS = [1, 7, 30] as const;
export const LOG_FILTERS = ["all", "alerts", "events"] as const;

export type InverterSection = (typeof SECTIONS)[number];
export type TrendMetric = (typeof TREND_METRICS)[number];
export type TrendDays = (typeof TREND_DAYS)[number];
export type LogFilter = (typeof LOG_FILTERS)[number];

export type InverterPlace =
  | { tab: "inverter"; section: Exclude<InverterSection, "trends" | "log"> }
  | { tab: "inverter"; section: "trends"; metric?: TrendMetric; days?: TrendDays; phases?: readonly PhaseName[] }
  | { tab: "inverter"; section: "log"; filter?: LogFilter };
export type Route =
  | { tab: "now" }
  /** A null date follows the station's calendar across midnight. */
  | { tab: "history"; period: Period; date: string | null }
  | InverterPlace;
export type Tab = Route["tab"];

const oneOf = <T extends string | number>(options: readonly T[], part: string | undefined): T =>
  options.find((option) => String(option) === part) ?? options[0];

/** Phases in an address: "L1-L3"; all of them when it names none. */
const NO_PHASES = "none";
function readPhases(part = ""): readonly PhaseName[] {
  const named = PHASES.filter((phase) => part.split("-").includes(phase));
  return named.length || part === NO_PHASES ? named : PHASES;
}
const phasesPart = (phases: readonly PhaseName[] = PHASES) =>
  phases.length === PHASES.length ? null : phases.join("-") || NO_PHASES;

export function readRoute(path: string): Route {
  const [tab, first, second, third, fourth] = path.split("/").filter(Boolean);
  switch (tab) {
    case "history":
      return { tab, period: oneOf(PERIODS, first), date: second && calendarDayMs(second) != null ? second : null };
    case "inverter": {
      const section = oneOf(SECTIONS, first);
      if (section === "trends")
        return {
          tab,
          section,
          metric: oneOf(TREND_METRICS, second),
          days: oneOf(TREND_DAYS, third),
          ...(second === "grid" && { phases: readPhases(fourth) }),
        };
      if (section === "log") return { tab, section, filter: oneOf(LOG_FILTERS, second) };
      return { tab, section };
    }
    default:
      return { tab: "now" };
  }
}

/** An address without the parts at its end that open by default. */
function address(tab: Tab, ...parts: [part: string | number | null | undefined, byDefault: string | number | null][]) {
  const told = parts.findLastIndex(([part, byDefault]) => part != null && part !== byDefault) + 1;
  return ["", tab, ...parts.slice(0, told).map(([part, byDefault]) => part ?? byDefault)].join("/");
}

export function addressOf(to: Route): string {
  switch (to.tab) {
    case "now":
      return "/";
    case "history":
      return address(to.tab, [to.period, PERIODS[0]], [to.date, null]);
    case "inverter": {
      const section = [to.section, SECTIONS[0]] as [string, string];
      if (to.section === "trends")
        return address(
          to.tab,
          section,
          [to.metric, TREND_METRICS[0]],
          [to.days, TREND_DAYS[0]],
          [to.metric === "grid" ? phasesPart(to.phases) : null, null],
        );
      if (to.section === "log") return address(to.tab, section, [to.filter, LOG_FILTERS[0]]);
      return address(to.tab, section);
    }
  }
}

export const route = signal<Route>({ tab: "now" });

/** Takes the place from the address, now and whenever Back or Forward changes it. */
export function followAddress(): void {
  const read = () => {
    route.value = readRoute(location.pathname);
  };
  read();
  const canonical = addressOf(route.value);
  if (location.pathname !== canonical) history.replaceState(null, "", canonical);
  window.addEventListener("popstate", read);
}

/** Opens a place, as a step that Back returns from: from its top, unless the reader `stays`
 *  by the controls they have just used. */
export function open(to: Route, { stays = false } = {}): void {
  const next = addressOf(to);
  if (location.pathname !== next) history.pushState(null, "", next);
  route.value = to;
  if (!stays) window.scrollTo({ top: 0 });
}

/** Changes what the present place shows: no new step for Back, and the page stays where it is. */
export function adjust(to: Route): void {
  history.replaceState(null, "", addressOf(to));
  route.value = to;
}
