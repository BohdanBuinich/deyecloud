import { useI18n } from "../../i18n/Locale";
/* Operator settings: the battery capacity used by the forecast, the low-charge
   threshold, the charge the inverter shuts down at, the import tariff. A field shows its error once it is left (or on
   Save), right under itself. */
import { useEffect, useState } from "preact/hooks";
import { getSettings, saveSettings, type Settings } from "../../api/endpoints";
import { ApiError } from "../../api/http";
import { DEFAULT_CUTOFF_SOC } from "../../../shared/contract";
import type { MessageId } from "../../i18n/catalog";
import { Icon } from "../../ui/Icon";
import { Sheet } from "../../ui/Sheet";
import { Empty, Skeleton } from "../../ui/States";
import { toast } from "../../ui/Toast";

type Key = keyof Settings;
type Form = Record<Key, string>;

const parse = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
const inRange = (v: string, lo: number, hi: number) => Number.isFinite(parse(v)) && parse(v) >= lo && parse(v) <= hi;

const FIELDS: { k: Key; label: MessageId; unit: MessageId | "%"; mode: "numeric" | "decimal"; help: MessageId; error: MessageId; valid: (v: string) => boolean }[] = [
  { k: "capKwh", label: "settings.capacity", unit: "unit.kwh", mode: "decimal", help: "settings.capacityHelp",
    error: "settings.capacityError", valid: (v) => !v || inRange(v, 1, 200) },
  { k: "lowSoc", label: "settings.lowCharge", unit: "%", mode: "numeric", help: "settings.lowChargeHelp",
    error: "settings.lowChargeError", valid: (v) => inRange(v, 5, 60) && Number.isInteger(parse(v)) },
  { k: "cutoffSoc", label: "settings.cutoff", unit: "%", mode: "numeric", help: "settings.cutoffHelp",
    error: "settings.cutoffError", valid: (v) => !v || (inRange(v, 0, 50) && Number.isInteger(parse(v))) },
  { k: "rate", label: "settings.rate", unit: "settings.rateUnit", mode: "decimal", help: "settings.rateHelp",
    error: "settings.rateError", valid: (v) => !v || inRange(v, 0, 100) },
];

export function SettingsSheet({ measuredCap, onClose, onSaved }: { measuredCap: number | null; onClose: () => void; onSaved: (s: Settings) => void }) {
  const { t: msg, format: { k1, inputNumber } } = useI18n();
  const [saved, setSaved] = useState<Form | null>(null);
  const [form, setForm] = useState<Form>({ capKwh: "", lowSoc: "", cutoffSoc: "", rate: "" });
  const [touched, setTouched] = useState<Partial<Record<Key, boolean>>>({});
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    const show = (v: number | null) => v == null ? "" : inputNumber.format(v);
    getSettings().then((s) => {
      const f = { capKwh: show(s.capKwh), lowSoc: String(s.lowSoc), cutoffSoc: s.cutoffSoc == null ? "" : String(s.cutoffSoc), rate: show(s.rate) };
      setSaved(f); setForm(f);
    }).catch(() => setLoadFailed(true));
  }, [inputNumber]);

  const errors = Object.fromEntries(FIELDS.map((f) => [f.k, f.valid(form[f.k].trim()) ? "" : msg(f.error)])) as Form;
  const dirty = !!saved && FIELDS.some((f) => form[f.k].trim() !== saved[f.k]);
  const invalid = Object.values(errors).some(Boolean);

  const submit = async () => {
    setTouched({ capKwh: true, lowSoc: true, cutoffSoc: true, rate: true });
    if (invalid || !dirty || saving) return;
    setSaving(true);
    try {
      const body: Settings = {
        capKwh: form.capKwh.trim() ? parse(form.capKwh) : null,
        lowSoc: Math.round(parse(form.lowSoc)),
        cutoffSoc: form.cutoffSoc.trim() ? Math.round(parse(form.cutoffSoc)) : null,
        rate: form.rate.trim() ? parse(form.rate) : null,
      };
      const r = await saveSettings(body);
      onSaved(r.settings);
      toast("settings.saved");
      onClose();
    } catch (e) {
      toast(e instanceof ApiError && e.status === 400 ? "settings.check" : "settings.saveFailed", { tone: "low" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet title={msg("common.settings")} onClose={onClose}>
      {loadFailed ? <Empty icon="offline">{msg("settings.loadFailed")}</Empty> : !saved ? <Skeleton height={280} /> : (
        <form className="form" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {FIELDS.map(({ k, label, unit, mode, help }) => {
            const err = touched[k] ? errors[k] : "";
            const id = `setting-${k}`;
            const measured = measuredCap != null ? msg("settings.capacityExample", { capacity: k1.format(measuredCap) }) : "";
            return (
              <div key={k} className="field" data-invalid={!!err}>
                <label htmlFor={id}>{msg(label)}</label>
                <div className="input">
                  <input id={id} name={k} inputMode={mode} autoComplete="off" value={form[k]}
                    placeholder={k === "capKwh" ? (measuredCap ? k1.format(measuredCap) : undefined) : k === "cutoffSoc" ? String(DEFAULT_CUTOFF_SOC) : undefined}
                    aria-invalid={!!err} aria-describedby={`${id}-note`}
                    onInput={(e) => setForm({ ...form, [k]: e.currentTarget.value })}
                    onBlur={() => setTouched((t) => ({ ...t, [k]: true }))} />
                  <span className="input-unit">{unit === "%" ? unit : msg(unit)}</span>
                </div>
                <p className={err ? "field-error" : "field-help"} id={`${id}-note`}>{err ? <><Icon name="alert" />{err}</> : msg(help, { measured })}</p>
              </div>
            );
          })}
          <div className="form-actions">
            <button type="button" className="btn is-quiet" onClick={onClose}>{msg("common.cancel")}</button>
            <button type="submit" className="btn" disabled={!dirty || saving}>{saving ? <><span className="spinner" aria-hidden="true" />{msg("settings.saving")}</> : msg("settings.save")}</button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
