import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import { installReporter, report } from "./app/report";
import { installUpdater } from "./app/update";
import { SIGNED_OUT } from "./api/http";
import { setRole } from "./state/session";
import { BUILD } from "../shared/build";
import { LocaleProvider } from "./i18n/Locale";
import "./styles/index.css";

installReporter();
installUpdater({
  own: BUILD,
  storage: (() => { try { return window.sessionStorage; } catch { return null; } })(),
  reload: () => location.reload(),
  report,
});

window.addEventListener(SIGNED_OUT, () => setRole("public"));

// Installed apps can resume without a navigation. Check when they return or reconnect.
const UPDATE_EVERY_MS = 30 * 60 * 1000;
registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    let lastCheck = 0;
    const check = () => {
      if (document.hidden || !navigator.onLine || Date.now() - lastCheck < 5000) return;
      lastCheck = Date.now();
      void reg.update().catch(() => {});
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    window.addEventListener("online", check);
    setInterval(check, UPDATE_EVERY_MS);
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LocaleProvider><App /></LocaleProvider>
  </StrictMode>
);
