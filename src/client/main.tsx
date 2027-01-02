import { render } from "preact";
import App from "./App";
import { SIGNED_OUT } from "./api/http";
import { installReporter } from "./app/report";
import { followAddress } from "./app/route";
import { installServiceWorker } from "./app/serviceWorker";
import { installSplash } from "./app/splash";
import { outdated } from "./app/version";
import { installAppearance } from "./state/appearance";
import { setRole } from "./state/session";
import { station } from "./live/station";
import "./styles/index.css";

installReporter();
installAppearance();
installServiceWorker();
followAddress();
window.addEventListener(SIGNED_OUT, () => setRole("public"));

// Before the render, so the splash leaves even if that fails.
void installSplash(() => outdated.value || station.contact.value !== "checking");
render(<App />, document.getElementById("root")!);
