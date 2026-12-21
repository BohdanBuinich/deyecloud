/* Settings for the battery forecast, alerts and the cost estimate in History. */
import { useState } from "preact/hooks";
import { DEFAULT_CUTOFF_SOC } from "../../../shared/contract";
import { getSettings, saveSettings, type Settings } from "../../api/endpoints";
import { ApiError } from "../../api/http";
import type { MessageId } from "../../i18n/catalog";
import { useI18n } from "../../i18n/Locale";
import { useLoad } from "../../ui/hooks";
import { Icon } from "../../ui/Icon";
import { Sheet } from "../../ui/Sheet";
import { Failed, Skeleton } from "../../ui/States";
import { toast } from "../../ui/Toast";

type FieldKey = keyof Settings;
type Form = Record<FieldKey, string>;
interface Field {
  key: FieldKey;
  label: MessageId;
  unit: MessageId | "%";
  inputMode: "numeric" | "decimal";
  help: MessageId;
  error: MessageId;
  valid: (value: string) => boolean;
}

function parseNumber(value: string) {
  return Number(value.replace(/\s/g, "").replace(",", "."));
}

function inRange(value: string, min: number, max: number) {
  const parsed = parseNumber(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max;
}

const BATTERY_FIELDS: Field[] = [
  { key: "capKwh", label: "settings.capacity", unit: "unit.kwh", inputMode: "decimal", help: "settings.capacityHelp",
    error: "settings.capacityError", valid: (value) => !value || inRange(value, 1, 200) },
  { key: "lowSoc", label: "settings.lowCharge", unit: "%", inputMode: "numeric", help: "settings.lowChargeHelp",
    error: "settings.lowChargeError", valid: (value) => inRange(value, 5, 60) && Number.isInteger(parseNumber(value)) },
  { key: "cutoffSoc", label: "settings.cutoff", unit: "%", inputMode: "numeric", help: "settings.cutoffHelp",
    error: "settings.cutoffError", valid: (value) => !value || (inRange(value, 0, 50) && Number.isInteger(parseNumber(value))) },
];
const TARIFF_FIELD: Field = {
  key: "rate", label: "settings.rate", unit: "settings.rateUnit", inputMode: "decimal", help: "settings.rateHelp",
  error: "settings.rateError", valid: (value) => !value || inRange(value, 0, 100),
};
const FIELDS = [...BATTERY_FIELDS, TARIFF_FIELD];

interface SettingsActions { measuredCap: number | null; onClose: () => void; onSaved: (settings: Settings) => void }

export function SettingsSheet(props: SettingsActions) {
  const { t: msg } = useI18n();
  const { data, error, reload } = useLoad(getSettings, "inverter-settings");
  return (
    <Sheet title={msg("common.settings")} onClose={props.onClose}>
      {data ? <SettingsForm initial={data} {...props} />
        : error ? <Failed text={msg("settings.loadFailed")} retry={reload} /> : <Skeleton height={280} />}
    </Sheet>
  );
}

function SettingsForm({ initial, measuredCap, onClose, onSaved }: SettingsActions & { initial: Settings }) {
  const { t: msg, format: { k1, inputNumber } } = useI18n();
  const [original] = useState<Form>(() => ({
    capKwh: initial.capKwh == null ? "" : inputNumber.format(initial.capKwh),
    lowSoc: String(initial.lowSoc),
    cutoffSoc: initial.cutoffSoc == null ? "" : String(initial.cutoffSoc),
    rate: initial.rate == null ? "" : inputNumber.format(initial.rate),
  }));
  const [form, setForm] = useState(original);
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [saving, setSaving] = useState(false);
  const errors = FIELDS.filter(({ key, valid }) => !valid(form[key].trim()));
  const dirty = FIELDS.some(({ key }) => form[key].trim() !== original[key]);

  async function submit() {
    setTouched({ capKwh: true, lowSoc: true, cutoffSoc: true, rate: true });
    if (errors.length || !dirty || saving) return;
    setSaving(true);
    try {
      const optional = (value: string) => value.trim() ? parseNumber(value) : null;
      const result = await saveSettings({
        capKwh: optional(form.capKwh),
        lowSoc: parseNumber(form.lowSoc),
        cutoffSoc: optional(form.cutoffSoc),
        rate: optional(form.rate),
      });
      onSaved(result.settings);
      toast("settings.saved");
      onClose();
    } catch (error) {
      toast(error instanceof ApiError && error.status === 400 ? "settings.check" : "settings.saveFailed", { tone: "low" });
    } finally {
      setSaving(false);
    }
  }

  function renderField({ key, label, unit, inputMode, help }: Field) {
    const error = touched[key] ? errors.find((field) => field.key === key)?.error : undefined;
    const id = `setting-${key}`;
    const measured = measuredCap == null ? "" : msg("settings.capacityExample", { capacity: k1.format(measuredCap) });
    const placeholder = key === "cutoffSoc" ? String(DEFAULT_CUTOFF_SOC)
      : key === "capKwh" && measuredCap != null ? k1.format(measuredCap) : undefined;
    return (
      <div key={key} className="field" data-invalid={!!error}>
        <label htmlFor={id}>{msg(label)}</label>
        <div className="input">
          <input id={id} name={key} inputMode={inputMode} autoComplete="off" value={form[key]} placeholder={placeholder}
            aria-invalid={!!error} aria-describedby={`${id}-note`}
            onInput={(event) => { const value = event.currentTarget.value; setForm((previous) => ({ ...previous, [key]: value })); }}
            onBlur={() => setTouched((previous) => ({ ...previous, [key]: true }))} />
          <span className="input-unit">{unit === "%" ? unit : msg(unit)}</span>
        </div>
        <p className={error ? "field-error" : "field-help"} id={`${id}-note`}>
          {error ? <><Icon name="alert" />{msg(error)}</> : msg(help, { measured })}
        </p>
      </div>
    );
  }

  return (
    <form className="form" noValidate onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <fieldset className="settings-fields">
        <legend>{msg("common.battery")}</legend>
        {BATTERY_FIELDS.map(renderField)}
      </fieldset>
      {renderField(TARIFF_FIELD)}
      <div className="form-actions">
        <button type="button" className="btn is-quiet" onClick={onClose}>{msg("common.cancel")}</button>
        <button type="submit" className="btn" disabled={!dirty || saving}>
          {saving ? <><span className="spinner" aria-hidden="true" />{msg("settings.saving")}</> : msg("settings.save")}
        </button>
      </div>
    </form>
  );
}
