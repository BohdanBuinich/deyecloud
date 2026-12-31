/* The bar on every screen: the building, the navigation, how old the data is, preferences. */
import type { Status } from "../../../shared/contract";
import { shellCatalog } from "../../../shared/locales/shell";
import type { Tab } from "../../app/router";
import { NBSP } from "../../domain/format";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import { SettingsMenu } from "../../ui/SettingsMenu";
import { Icon } from "../../ui/Icon";
import { Freshness } from "./Freshness";
import { Navigation } from "./Navigation";

/** Keeps a short last part of an address ("…, 12a") on one line with what precedes it. */
const unbroken = (address: string) => address.replace(/,\s+(\S{1,6})$/, `,${NBSP}$1`);

/** The building's name, or the app's before the first answer. */
export function useBuildingName(status: Status | null): string {
  const { locale } = useI18n();
  return status?.station.name ?? shellCatalog[locale].app.name;
}

export function AppBar({
  tab,
  go,
  status,
  state,
  now,
  offline,
}: {
  tab: Tab;
  go: (tab: Tab) => void;
  status: Status | null;
  state: NowState;
  now: number;
  offline: boolean;
}) {
  const name = useBuildingName(status);
  const address = status?.station.address;
  return (
    <header className="appbar">
      <div className="brand">
        <span className="brand-mark">
          <Icon name="logo" />
        </span>
        <div className="brand-text">
          <b role="heading" aria-level={1}>
            {name}
          </b>
          {address && <small>{unbroken(address)}</small>}
        </div>
      </div>
      <Navigation tab={tab} go={go} state={state} />
      <div className="appbar-tools">
        <Freshness state={state} now={now} offline={offline} />
        <SettingsMenu />
      </div>
    </header>
  );
}
