import type { ComponentChildren } from "preact";

/** A titled surface. `aside` sits at the end of the title row (a date, a unit, a count). */
export function Card({
  title,
  aside,
  children,
  className = "",
  labelId,
}: {
  title?: ComponentChildren;
  aside?: ComponentChildren;
  children: ComponentChildren;
  className?: string;
  labelId?: string;
}) {
  return (
    <section className={`card ${className}`} aria-labelledby={title ? labelId : undefined}>
      {title != null && (
        <header className="card-head">
          <h2 id={labelId}>{title}</h2>
          {aside != null && <span className="card-aside">{aside}</span>}
        </header>
      )}
      {children}
    </section>
  );
}
