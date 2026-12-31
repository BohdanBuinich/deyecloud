/* A screen loaded on first use: residents never download the operator's screens. A chunk
   that fails to load (the network dropped) offers a reload. */
import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import { useI18n } from "../i18n/useI18n";
import { Card } from "./Card";
import { RowsPlaceholder } from "./Placeholder";
import { FailedCard } from "./States";

export function lazy<P extends object>(
  load: () => Promise<ComponentType<P>>,
): ComponentType<P> & { preload: () => void } {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<ComponentType<P>> | null = null;
  const start = () =>
    (pending ??= load().then(
      (c) => (loaded = c),
      (e: unknown) => {
        pending = null;
        throw e;
      },
    ));
  function Lazy(props: P) {
    const { t: msg } = useI18n();
    const [Screen, setScreen] = useState(() => loaded);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      // What was drawn decides, not `loaded`: the screen may have arrived since.
      if (Screen) return;
      let shown = true;
      start().then(
        (c) => {
          if (shown) setScreen(() => c);
        },
        () => {
          if (shown) setFailed(true);
        },
      );
      return () => {
        shown = false;
      };
    }, [Screen]);
    if (Screen) return <Screen {...props} />;
    return failed ? (
      <FailedCard text={msg("app.screenLoadFailed")} retry={async () => location.reload()} />
    ) : (
      <Card>
        <RowsPlaceholder />
      </Card>
    );
  }
  return Object.assign(Lazy, {
    preload: () => {
      start().catch(() => {});
    },
  });
}
