interface Settings { capKwh: number | null; lowSoc: number; rate: number | null }
const DEFAULT_LOW_SOC = 20;
export function readSettings(raw: any): Settings {
  const num = (v: unknown, lo: number, hi: number) => { const n = Number(v); return v != null && v !== "" && Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  const low = num(raw?.lowSoc, 5, 60);
  return { capKwh: num(raw?.capKwh, 1, 200), lowSoc: low != null ? Math.round(low) : DEFAULT_LOW_SOC, rate: num(raw?.rate, 0, 100) };
}
export async function loadSettings(db: D1Database): Promise<Settings> {
  const row = (await db.prepare("SELECT v FROM meta WHERE k='settings'").first()) as { v: string } | null;
  let raw: any = {};
  try { raw = row ? JSON.parse(row.v) : {}; } catch {}
  return readSettings(raw);
}
export async function updateSettings(db: D1Database, body: Record<string, unknown>) {
  const errors: Record<string, string> = {};
  const field = (k: string, lo: number, hi: number, int = false) => {
    const v = body[k];
    if (v === null || v === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < lo || n > hi || (int && !Number.isInteger(n))) { errors[k] = `${lo}–${hi}`; return null; }
    return n;
  };
  const next = { capKwh: field("capKwh", 1, 200), lowSoc: field("lowSoc", 5, 60, true) ?? DEFAULT_LOW_SOC, rate: field("rate", 0, 100) };
  if (Object.keys(errors).length) return { ok: false as const, errors };
  await db.prepare("INSERT INTO meta (k,v) VALUES ('settings',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(JSON.stringify(next)).run();
  return { ok: true as const, settings: next };
}
