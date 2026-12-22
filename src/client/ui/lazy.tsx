/* A screen loaded on first use: residents never download the operator's screens. A chunk
   that fails to load (a deploy replaced it, or the network dropped) offers a reload. */
import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import { useI18n } from "../i18n/useI18n";
import { FailedCard, LoadingCard } from "./States";

export function lazy<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<ComponentType<P>> | null = null;
  const start = () => (pending ??= load().then((c) => (loaded = c), (e: unknown) => { pending = null; throw e; }));
  return function Lazy(props: P) {
    const { t: msg } = useI18n();
    const [, ready] = useState(0);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (loaded) return;
      let live = true;
      start().then(() => { if (live) ready(1); }, () => { if (live) setFailed(true); });
      return () => { live = false; };
    }, []);
    if (loaded) { const C = loaded; return <C {...props} />; }
    return failed ? <FailedCard text={msg("app.screenLoadFailed")} retry={() => location.reload()} /> : <LoadingCard height={240} />;
  };
}
