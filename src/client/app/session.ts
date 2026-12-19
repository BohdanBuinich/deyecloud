/* Who is looking: a resident (public building view) or the operator (PIN). */
import { useCallback, useEffect, useState } from "react";
import { getSession, postLogout, type Session } from "../api/endpoints";
import { SIGNED_OUT } from "../api/http";
import { useWindowEvent } from "../ui/hooks";

export interface SessionState {
  session: Session | null;      // null until the first answer
  operator: boolean;
  signedIn: (s: Session) => void;
  logout: () => Promise<void>;
}

export function useSession(): SessionState {
  const [session, setSession] = useState<Session | null>(null);

  // Offline on first load: assume the public building view, which works from cache.
  const load = useCallback(() => {
    getSession().then(setSession).catch(() => setSession((s) => s ?? { authed: false, role: null, building: true }));
  }, []);
  useEffect(load, [load]);
  useWindowEvent(SIGNED_OUT, load);

  return {
    session,
    operator: session?.role === "operator",
    signedIn: setSession,
    logout: postLogout,
  };
}
