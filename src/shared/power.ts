/* Grid state, outages and energy by source, from the 5-minute samples.
   Pure functions shared by the Worker (outage minutes, "since", events) and the
   client (the day chart, today's tiles and the outage list). */

export interface Sample {
  ts: number;
  use_power: number | null;
  grid_power: number | null;
  batt_power: number | null; // + discharge / − charge (Deye sign)
  soc: number | null;
  grid_v?: number | null; // highest grid phase voltage, when the inverter reported it
}

/** A grid phase above this is "power is on". Below it the inverter sees no mains. */
export const GRID_ON_V = 150;
/** One sample stands for the time until the next one, but never longer than this. */
export const SAMPLE_SPAN_S = 10 * 60;
const FLOW_W = 30;

/** Is mains present at this sample? null = the sample cannot tell. */
export function gridOn(s: Pick<Sample, "grid_power" | "batt_power" | "grid_v">): boolean | null {
  const v = s.grid_v;
  if (v != null && Number.isFinite(v)) return v >= GRID_ON_V;
  // Older samples carry no voltage: importing means mains is there; the battery
  // carrying the house with nothing from the grid means it is not.
  const g = s.grid_power, b = s.batt_power;
  if (g != null && Math.abs(g) > FLOW_W) return true;
  if (b != null && b > FLOW_W) return false;
  if (b != null && b < -FLOW_W) return true; // charging needs mains (no solar here)
  return null;
}

export interface Span { from: number; to: number; on: boolean | null }

/** Consecutive samples merged into on / off / unknown stretches. A gap in the data
 *  longer than SAMPLE_SPAN_S becomes an unknown stretch; an ambiguous sample keeps
 *  the state before it. */
export function spans(samples: Sample[], until?: number): Span[] {
  const out: Span[] = [];
  const push = (from: number, to: number, on: boolean | null) => {
    if (to <= from) return;
    const last = out[out.length - 1];
    if (last && last.on === on && last.to >= from) last.to = Math.max(last.to, to);
    else out.push({ from, to, on });
  };
  let prev: boolean | null = null;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const next = samples[i + 1]?.ts ?? (until != null ? Math.max(s.ts, until) : s.ts + SAMPLE_SPAN_S / 2);
    const end = Math.min(next, s.ts + SAMPLE_SPAN_S);
    const on: boolean | null = gridOn(s) ?? prev;
    push(s.ts, end, on);
    if (end < next) push(end, next, null);
    prev = on;
  }
  return out;
}

/** Minutes without mains inside [from, to), and how many minutes the data covers. */
export function outageMinutes(sp: Span[], from: number, to: number): { out: number; known: number } {
  let out = 0, known = 0;
  for (const s of sp) {
    const o = Math.max(0, Math.min(s.to, to) - Math.max(s.from, from));
    if (!o || s.on == null) continue;
    known += o;
    if (!s.on) out += o;
  }
  return { out: Math.round(out / 60), known: Math.round(known / 60) };
}

/** When the current grid state began. Short unknown gaps (a missed poll) do not
 *  break a stretch; the state before and after them must match. */
export function currentSince(sp: Span[]): { on: boolean; since: number } | null {
  const known = sp.filter((s) => s.on != null);
  const last = known[known.length - 1];
  if (!last) return null;
  let since = last.from;
  for (let i = known.length - 2; i >= 0; i--) {
    if (known[i].on !== last.on || since - known[i].to > 30 * 60) break;
    since = known[i].from;
  }
  return { on: last.on!, since };
}

/** Value of a series at time t: linear between the two samples around it. */
export function socAt(samples: Sample[], t: number): number | null {
  let a: Sample | null = null, b: Sample | null = null;
  for (const s of samples) {
    if (s.soc == null) continue;
    if (s.ts <= t) a = s; else { b = s; break; }
  }
  if (a && b && b.ts - a.ts <= 2 * SAMPLE_SPAN_S) return a.soc! + (b.soc! - a.soc!) * (t - a.ts) / (b.ts - a.ts);
  if (a && t - a.ts <= SAMPLE_SPAN_S) return a.soc;
  if (b && b.ts - t <= SAMPLE_SPAN_S) return b.soc;
  return null;
}

/** Energy (kWh) the building used inside [from, to), split by where it came from. */
export function energy(samples: Sample[], from: number, to: number): { grid: number; batt: number; covered: number } {
  let grid = 0, batt = 0, covered = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const end = Math.min(samples[i + 1]?.ts ?? s.ts + SAMPLE_SPAN_S / 2, s.ts + SAMPLE_SPAN_S);
    const dt = Math.max(0, Math.min(end, to) - Math.max(s.ts, from));
    if (!dt) continue;
    covered += dt;
    const use = Math.max(0, s.use_power ?? 0);
    const fromBatt = Math.min(use, Math.max(0, s.batt_power ?? 0));
    batt += (fromBatt * dt) / 3.6e6;
    grid += ((use - fromBatt) * dt) / 3.6e6;
  }
  return { grid, batt, covered };
}

export interface Hour {
  h: number; from: number; to: number;
  future: boolean;
  /** "ok" mains all hour · "batt" no mains all hour · "mixed" both · "none" no data */
  state: "ok" | "batt" | "mixed" | "none";
  grid: number; batt: number; // kWh
  socA: number | null; socB: number | null;
}

export interface Outage { from: number; to: number; min: number; ongoing: boolean; socA: number | null; socB: number | null; batt: number }

export interface DayModel {
  hours: Hour[];
  outages: Outage[];
  grid: number; batt: number;
  outMin: number;
  spans: Span[];
}

/** Everything the day views need, for one station-local day [start, start + 24 h)
 *  (23 or 25 h on a clock change: `hourStarts` carries the real boundaries). */
export function dayModel(samples: Sample[], hourStarts: number[], dayEnd: number, now: number): DayModel {
  const sorted = samples.filter((s) => s.ts >= hourStarts[0] && s.ts < dayEnd).sort((a, b) => a.ts - b.ts);
  const lastTs = sorted.length ? sorted[sorted.length - 1].ts : null;
  // The newest sample stands until "now" when it is recent (an ongoing state), else for one span.
  const until = lastTs != null && now - lastTs <= 2 * SAMPLE_SPAN_S ? Math.min(now, dayEnd) : undefined;
  const sp = spans(sorted, until);
  const hours: Hour[] = hourStarts.map((from, h) => {
    const to = hourStarts[h + 1] ?? dayEnd;
    if (from >= now) return { h, from, to, future: true, state: "none", grid: 0, batt: 0, socA: null, socB: null };
    const end = Math.min(to, now);
    const e = energy(sorted, from, end);
    const o = outageMinutes(sp, from, end);
    const state = o.known === 0 ? "none" : o.out === 0 ? "ok" : o.out >= o.known - 1 ? "batt" : "mixed";
    return { h, from, to, future: false, state, grid: e.grid, batt: e.batt, socA: socAt(sorted, from), socB: socAt(sorted, Math.min(end, lastTs ?? end)) };
  });
  const outages: Outage[] = sp.filter((s) => s.on === false).map((s) => ({
    from: s.from, to: s.to, min: Math.round((s.to - s.from) / 60),
    ongoing: until != null && s.to >= until - 1,
    socA: socAt(sorted, s.from), socB: socAt(sorted, Math.min(s.to, lastTs ?? s.to)),
    batt: energy(sorted, s.from, s.to).batt,
  }));
  return {
    hours, outages, spans: sp,
    grid: hours.reduce((a, o) => a + o.grid, 0),
    batt: hours.reduce((a, o) => a + o.batt, 0),
    outMin: outages.reduce((a, o) => a + o.min, 0),
  };
}

export interface PowerEvent { at: number; kind: "lost" | "restored"; soc: number | null; offMin?: number }

/** Mains lost / restored, newest first. A restore carries how long the outage lasted. */
export function powerEvents(samples: Sample[]): PowerEvent[] {
  const sp = spans(samples).filter((s) => s.on != null);
  const ev: PowerEvent[] = [];
  for (let i = 1; i < sp.length; i++) {
    const a = sp[i - 1], b = sp[i];
    if (a.on === b.on) continue;
    if (b.on === false) ev.push({ at: b.from, kind: "lost", soc: socAt(samples, b.from) });
    else ev.push({ at: b.from, kind: "restored", soc: socAt(samples, b.from), offMin: Math.round((a.to - a.from) / 60) });
  }
  return ev.reverse();
}

/** Battery power averaged over the last `windowS` seconds of samples (W, Deye sign). */
export function avgBattW(samples: Sample[], now: number, windowS = 15 * 60): number | null {
  const recent = samples.filter((s) => s.ts > now - windowS && s.batt_power != null);
  if (!recent.length) return null;
  return recent.reduce((a, s) => a + s.batt_power!, 0) / recent.length;
}

export interface Eta { hours: number; at: number }
export interface Forecast { empty?: Eta; full?: Eta; reserve?: Eta }

/** Off mains: how long the battery lasts at the current draw. On mains: when it is
 *  full at the current charge rate, and how long it would carry the present load.
 *  A field is left out when there is no honest answer. */
export function forecast(o: { soc: number | null; capKwh: number | null; floorSoc: number; battW: number | null; loadW: number | null; gridOn: boolean; now: number }): Forecast {
  const { soc, capKwh, floorSoc, battW, loadW, gridOn: on, now } = o;
  const f: Forecast = {};
  if (soc == null || !capKwh || capKwh <= 0) return f;
  const usable = Math.max(0, (soc - floorSoc) / 100) * capKwh;
  const eta = (hours: number, max: number): Eta | undefined =>
    hours > 0 && hours < max ? { hours, at: Math.round((now + hours * 3600) / 300) * 300 } : undefined;
  if (!on) {
    if (battW != null && battW >= 50) f.empty = eta(usable / (battW / 1000), 96);
    return f;
  }
  if (battW != null && battW < -50 && soc < 99) f.full = eta(((100 - soc) / 100) * capKwh / (-battW / 1000), 48);
  if (loadW != null && loadW > 50) f.reserve = eta(usable / (loadW / 1000), 96);
  return f;
}
