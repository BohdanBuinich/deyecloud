/* Settings for the battery forecast, alerts and the cost estimate in History. */
import { useState } from "preact/hooks";
import * as v from "valibot";
import { DEFAULT_CUTOFF_SOC, Settings } from "../../../shared/contract";
import { saveSettings } from "../../api/endpoints";
import { ApiError } from "../../api/http";
import type { MessageId } from "../../i18n/catalog";
import { useI18n } from "../../i18n/useI18n";
import { SETTINGS_KEY, useSettings } from "../../hooks/useSettings";
import { screenCache } from "../../state/loaded";
import { Icon } from "../../ui/Icon";
import { Sheet } from "../../ui/Sheet";
import { RowsPlaceholder } from "../../ui/Placeholder";
import { Spinner } from "../../ui/Spinner";
import { Failed } from "../../ui/States";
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
}

const BATTERY_FIELDS: Field[] = [
  {
    key: "capKwh",
    label: "settings.capacity",
    unit: "unit.kwh",
    inputMode: "decimal",
    help: "settings.capacityHelp",
    error: "settings.capacityError",
  },
  {
    key: "lowSoc",
    label: "settings.lowCharge",
    unit: "%",
    inputMode: "numeric",
    help: "settings.lowChargeHelp",
    error: "settings.lowChargeError",
  },
  {
    key: "cutoffSoc",
    label: "settings.cutoff",
    unit: "%",
    inputMode: "numeric",
    help: "settings.cutoffHelp",
    error: "settings.cutoffError",
  },
];
const TARIFF_FIELD: Field = {
  key: "rate",
  label: "settings.rate",
  unit: "settings.rateUnit",
  inputMode: "decimal",
  help: "settings.rateHelp",
  error: "settings.rateError",
};
const FIELDS = [...BATTERY_FIELDS, TARIFF_FIELD];

/** A typed number, with a decimal comma or point; an empty field is null. */
const parseField = (text: string) => (text.trim() ? Number(text.replace(/\s/g, "").replace(",", ".")) : null);
const parseForm = (form: Form) =>
  Object.fromEntries(FIELDS.map(({ key }) => [key, parseField(form[key])])) as Record<FieldKey, number | null>;

interface SettingsActions {
  measuredCap: number | null;
  onClose: () => void;
}

export function SettingsSheet(props: SettingsActions) {
  const { t: msg } = useI18n();
  const { data, failed, loading, reload } = useSettings();
  return (
    <Sheet title={msg("common.settings")} onClose={props.onClose}>
      {/* The form is filled once, so it waits for the current values. */}
      {loading && !failed ? (
        <RowsPlaceholder rows={8} />
      ) : failed || !data ? (
        <Failed text={msg("settings.loadFailed")} retry={reload} />
      ) : (
        <SettingsForm initial={data} {...props} />
      )}
    </Sheet>
  );
}

function SettingsForm({ initial, measuredCap, onClose }: SettingsActions & { initial: Settings }) {
  const {
    t: msg,
    format: { k1, inputNumber },
  } = useI18n();
  const [original] = useState<Form>(() => ({
    capKwh: initial.capKwh == null ? "" : inputNumber.format(initial.capKwh),
    lowSoc: String(initial.lowSoc),
    cutoffSoc: initial.cutoffSoc == null ? "" : String(initial.cutoffSoc),
    rate: initial.rate == null ? "" : inputNumber.format(initial.rate),
  }));
  const [form, setForm] = useState(original);
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [saving, setSaving] = useState(false);
  const checked = v.safeParse(Settings, parseForm(form));
  const invalid = new Set(checked.issues?.map((issue) => issue.path?.[0].key));
  const dirty = FIELDS.some(({ key }) => form[key].trim() !== original[key]);

  async function submit() {
    setTouched({ capKwh: true, lowSoc: true, cutoffSoc: true, rate: true });
    if (!checked.success || !dirty || saving) return;
    setSaving(true);
    const cache = screenCache();
    try {
      const saved = await saveSettings(checked.output);
      if (cache !== screenCache()) return;
      cache.keep(SETTINGS_KEY, saved);
      toast("settings.saved");
      onClose();
    } catch (error) {
      if (cache !== screenCache()) return;
      toast(error instanceof ApiError && error.status === 400 ? "settings.check" : "settings.saveFailed", {
        tone: "low",
      });
    } finally {
      setSaving(false);
    }
  }

  function renderField({ key, label, unit, inputMode, help, error: errorText }: Field) {
    const error = touched[key] && invalid.has(key) ? errorText : undefined;
    const id = `setting-${key}`;
    const measured = measuredCap == null ? "" : msg("settings.capacityExample", { capacity: k1.format(measuredCap) });
    const placeholder =
      key === "cutoffSoc"
        ? String(DEFAULT_CUTOFF_SOC)
        : key === "capKwh" && measuredCap != null
          ? k1.format(measuredCap)
          : undefined;
    return (
      <div key={key} className="field" data-invalid={!!error}>
        <label htmlFor={id}>{msg(label)}</label>
        <div className="input">
          <input
            id={id}
            name={key}
            inputMode={inputMode}
            autoComplete="off"
            value={form[key]}
            placeholder={placeholder}
            aria-invalid={!!error}
            aria-describedby={`${id}-note`}
            onInput={(event) => {
              const value = event.currentTarget.value;
              setForm((previous) => ({ ...previous, [key]: value }));
            }}
            onBlur={() => setTouched((previous) => ({ ...previous, [key]: true }))}
          />
          <span className="input-unit">{unit === "%" ? unit : msg(unit)}</span>
        </div>
        <p className={error ? "field-error" : "field-help"} id={`${id}-note`}>
          {error ? (
            <>
              <Icon name="alert" />
              {msg(error)}
            </>
          ) : (
            msg(help, { measured })
          )}
        </p>
      </div>
    );
  }

  return (
    <form
      className="form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <fieldset className="settings-fields">
        <legend>{msg("common.battery")}</legend>
        {BATTERY_FIELDS.map(renderField)}
      </fieldset>
      {renderField(TARIFF_FIELD)}
      <div className="form-actions">
        <button type="button" className="btn is-quiet" onClick={onClose}>
          {msg("common.cancel")}
        </button>
        <button type="submit" className="btn" disabled={!dirty || saving}>
          {saving ? (
            <>
              <Spinner />
              {msg("settings.saving")}
            </>
          ) : (
            msg("settings.save")
          )}
        </button>
      </div>
    </form>
  );
}
