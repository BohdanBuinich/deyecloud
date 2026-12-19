import { useI18n } from "../i18n/Locale";
/* Modal dialog: a bottom sheet on phones, a centred dialog on wide screens (CSS).
   Focus moves to the title on open and back to the opener on close; Escape and the
   scrim close it; Tab stays inside. */
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon";

const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex='0']";

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t: msg } = useI18n();
  const id = useId();
  const box = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; });

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("h2")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); close.current(); return; }
      if (e.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  return (
    <div className="sheet-layer">
      <button type="button" className="sheet-scrim" aria-label={msg("common.closeDialog", { title: title })} tabIndex={-1} onClick={onClose} />
      <section ref={box} className="sheet" role="dialog" aria-modal="true" aria-labelledby={id}>
        <header className="sheet-head">
          <h2 id={id} tabIndex={-1}>{title}</h2>
          <button type="button" className="icon-btn" aria-label={msg("common.close")} onClick={onClose}><Icon name="close" /></button>
        </header>
        {children}
      </section>
    </div>
  );
}
