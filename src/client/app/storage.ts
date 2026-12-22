/* What this device remembers. A browser can refuse storage (private mode, full, blocked):
   then nothing is remembered and the app works on. */

export interface Store {
  get(key: string): string | null;
  /** Keeps a value, or forgets it when null; tells whether that worked. */
  set(key: string, value: string | null): boolean;
}

export function storeOver(area: () => Pick<Storage, "getItem" | "setItem" | "removeItem">): Store {
  return {
    get(key) { try { return area().getItem(key); } catch { return null; } },
    set(key, value) {
      try {
        if (value == null) area().removeItem(key); else area().setItem(key, value);
        return true;
      } catch { return false; }
    },
  };
}

/** Kept between visits. */
export const device = storeOver(() => window.localStorage);
/** Kept while this tab is open. */
export const tab = storeOver(() => window.sessionStorage);
