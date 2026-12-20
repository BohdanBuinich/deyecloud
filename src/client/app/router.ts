/* Three screens, each with its own address. Old addresses (/device, /day …) land on
   the screen that holds that content now, and the address bar is corrected. */
import { useCallback, useEffect, useState } from "preact/hooks";
import type { IconName } from "../ui/Icon";
import type { MessageId } from "../i18n/catalog";

export type Tab = "now" | "history" | "inverter";

export const TABS: { id: Tab; label: MessageId; icon: IconName; path: string }[] = [
  { id: "now", label: "common.now", icon: "now", path: "/" },
  { id: "history", label: "app.history", icon: "history", path: "/history" },
  { id: "inverter", label: "common.inverter", icon: "inverter", path: "/inverter" },
];

const pathOf = (t: Tab) => TABS.find((x) => x.id === t)!.path;

export function tabFromPath(path: string): Tab {
  if (/^\/(history|day|month|year)(\/|$)/.test(path)) return "history";
  if (/^\/(inverter|device)(\/|$)/.test(path)) return "inverter";
  return "now";
}

export function useRoute(): [Tab, (t: Tab) => void] {
  const [tab, setTab] = useState<Tab>(() => tabFromPath(location.pathname));

  useEffect(() => {
    const canonical = pathOf(tabFromPath(location.pathname));
    if (location.pathname !== canonical) history.replaceState(null, "", canonical);
    const onPop = () => setTab(tabFromPath(location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = useCallback((t: Tab) => {
    if (location.pathname !== pathOf(t)) history.pushState(null, "", pathOf(t));
    setTab(t);
    window.scrollTo({ top: 0 });
  }, []);

  return [tab, go];
}
