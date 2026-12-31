/* Shown in place of the app once the server runs a newer version: the old one may not
   understand its answers, so the only thing to do is refresh. */
import { useEffect, useRef, useState } from "preact/hooks";
import { openLatest } from "../../app/version";
import { useI18n } from "../../i18n/useI18n";
import { Icon } from "../../ui/Icon";

export function UpdateScreen() {
  const { t: msg } = useI18n();
  const [phase, setPhase] = useState<"ready" | "loading" | "failed">("ready");
  const loading = phase === "loading";
  const title = useRef<HTMLHeadingElement>(null);
  // It replaces everything, also what had the focus.
  useEffect(() => {
    title.current?.focus();
  }, []);

  function refresh() {
    if (loading) return;
    setPhase("loading");
    openLatest().catch(() => setPhase("failed"));
  }

  return (
    <main className="update">
      <div className="update-card" role="alertdialog" aria-labelledby="update-title" aria-describedby="update-text">
        <span className="update-badge" data-busy={loading}>
          <Icon name="refresh" />
        </span>
        <h1 id="update-title" ref={title} tabIndex={-1}>
          {msg("update.title")}
        </h1>
        <p id="update-text">{msg("update.text")}</p>
        <button type="button" className="btn" aria-disabled={loading} onClick={refresh}>
          {msg(loading ? "update.loading" : "update.refresh")}
        </button>
        <p className="update-error" role="status">
          {phase === "failed" && msg("update.failed")}
        </p>
      </div>
    </main>
  );
}
