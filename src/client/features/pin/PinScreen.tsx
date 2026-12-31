/* Operator sign-in. The dots sit over a real password field (paste, password
   managers and a hardware keyboard all work); the keypad is for touch. The wait after
   wrong PINs comes from the server's retryAfter. */
import { useEffect, useRef, useState } from "preact/hooks";
import type { LoginError } from "../../../shared/contract";
import { PIN_LENGTH } from "../../../shared/requirements";
import { postLogin } from "../../api/endpoints";
import { useCountdown } from "../../hooks/useCountdown";
import type { MessageId } from "../../i18n/catalog";
import { useI18n } from "../../i18n/useI18n";
import { Icon } from "../../ui/Icon";
import { Spinner } from "../../ui/Spinner";

const { min: MIN, max: MAX } = PIN_LENGTH;
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
const ERRORS: Record<LoginError, MessageId> = {
  invalid_pin: "auth.invalidPin",
  rate_limited: "auth.rateLimited",
  operator_not_configured: "auth.notConfigured",
};

/** `onTry` is called when a PIN is sent: time to fetch the screen behind it. */
export function PinScreen({ onTry, onDone }: { onTry: () => void; onDone: () => void }) {
  const { t: msg } = useI18n();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageId | null>(null);
  const [shakes, setShakes] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);
  const wait = useCountdown(lockedUntil);
  const input = useRef<HTMLInputElement>(null);
  const disabled = busy || wait > 0;
  const focus = () => input.current?.focus({ preventScroll: true });

  useEffect(() => {
    if (matchMedia("(hover: hover)").matches) focus();
  }, []);
  useEffect(() => {
    if (!disabled && error) focus();
  }, [disabled, error]);

  const submit = async () => {
    if (disabled || pin.length < MIN) return;
    setBusy(true);
    setError(null);
    onTry();
    try {
      const r = await postLogin(pin);
      if (r?.ok) {
        onDone();
        return;
      }
      setPin("");
      if (r?.retryAfter) setLockedUntil(Date.now() + r.retryAfter * 1000);
      setError(r?.error && Object.hasOwn(ERRORS, r.error) ? ERRORS[r.error] : "auth.unavailable");
      setShakes((n) => n + 1);
    } catch {
      setError("app.offlineToast");
    } finally {
      setBusy(false);
    }
  };
  const type = (d: string) => {
    if (!disabled && pin.length < MAX) {
      setPin(pin + d);
      setError(null);
    }
  };
  const message = wait
    ? msg("auth.retryAfter", { error: msg(error ?? "auth.rateLimited"), seconds: wait })
    : busy
      ? msg("auth.checking")
      : error
        ? msg(error)
        : "";

  return (
    <section className="pin" aria-labelledby="pin-title">
      <span className="pin-badge">
        <Icon name="lock" />
      </span>
      <h2 id="pin-title">{msg("auth.title")}</h2>
      <p className="pin-lead">{msg("auth.subtitle")}</p>
      <form
        className="pin-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="pin-field" data-disabled={disabled}>
          <span className="sr">{msg("auth.pinLabel")}</span>
          <input
            ref={input}
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            pattern="[0-9]*"
            maxLength={MAX}
            value={pin}
            disabled={disabled}
            aria-invalid={!!error}
            aria-describedby="pin-message"
            onInput={(e) => {
              setPin(e.currentTarget.value.replace(/\D/g, "").slice(0, MAX));
              setError(null);
            }}
          />
          <span key={shakes} className={`pin-dots${shakes && error ? " is-shaking" : ""}`} aria-hidden="true">
            {Array.from({ length: Math.max(MIN, pin.length) }, (_, i) => (
              <i key={i} data-on={i < pin.length} />
            ))}
          </span>
        </label>
        <p
          id="pin-message"
          className="pin-message"
          data-state={wait ? "locked" : busy ? "busy" : error ? "error" : "idle"}
          role="status"
        >
          {busy && <Spinner />}
          {message}
        </p>
      </form>
      <div className="keypad">
        {KEYS.map((d) => (
          <button key={d} type="button" disabled={disabled} onClick={() => type(d)}>
            {d}
          </button>
        ))}
        <button
          type="button"
          className="is-quiet"
          aria-label={msg("auth.erase")}
          disabled={disabled || !pin}
          onClick={() => setPin(pin.slice(0, -1))}
        >
          <Icon name="erase" />
        </button>
        <button type="button" disabled={disabled} onClick={() => type("0")}>
          0
        </button>
        <button
          type="button"
          className="is-go"
          aria-label={msg("auth.signIn")}
          disabled={disabled || pin.length < MIN}
          onClick={() => void submit()}
        >
          <Icon name="arrowR" />
        </button>
      </div>
    </section>
  );
}
