/* The frame of the Now screen's answer, its charge ring and fact, and its place while waiting. */
import type { ComponentChildren } from "preact";
import { useId } from "preact/hooks";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import { Icon, type IconName } from "../../ui/Icon";
import { Bone, Placeholder } from "../../ui/Placeholder";
import { Ring } from "../../ui/Ring";

export function Hero({ tone, icon, title, subtitle, children }: {
  tone: NowState["tone"]; icon: IconName; title: string; subtitle?: ComponentChildren; children?: ComponentChildren;
}) {
  const id = useId();
  return (
    <section className="hero" data-tone={tone} aria-labelledby={id}>
      <header className="hero-head">
        <span className="hero-icon"><Icon name={icon} /></span>
        <div>
          <h2 className="hero-title" id={id}>{title}</h2>
          {subtitle && <p className="hero-sub">{subtitle}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}

/** Charge in a ring; `old` when it is not a current one. */
export function ChargeRing({ soc, old }: { soc: number | null; old?: boolean }) {
  const { t: msg } = useI18n();
  const pct = soc == null ? null : Math.round(soc);
  return (
    <div className={`ring${old ? " is-dim" : ""}`} role="img" aria-label={pct == null ? msg("now.unknownCharge") : msg("now.charge", { charge: pct })}>
      <Ring percent={pct} size={124} radius={52} />
      <div className="ring-label" aria-hidden="true">
        <strong className={`num${pct != null && pct >= 100 ? " is-3" : ""}`}>{pct != null ? <>{pct}<small>%</small></> : "—"}</strong>
        <span>{msg("chart.charge")}</span>
      </div>
    </div>
  );
}

/** Beside the ring: a label, one big value, one line of context. */
export function Fact({ icon, label, value, note }: { icon?: IconName; label: string; value: string; note?: string }) {
  return (
    <dl className="fact">
      <dt className="fact-label">{icon && <Icon name={icon} />}{label}</dt>
      <dd className="fact-value num">{value}</dd>
      {note && <dd className="fact-note">{note}</dd>}
    </dl>
  );
}

export function HeroPlaceholder() {
  return (
    <section className="hero" data-tone="stale">
      <Placeholder className="is-hero">
        <div className="hero-head"><Bone width={48} height={48} /><Bone width="60%" height={54} /></div>
        <div className="hero-body"><div className="ring"><Bone height="100%" round /></div><Bone height={72} /></div>
      </Placeholder>
    </section>
  );
}
