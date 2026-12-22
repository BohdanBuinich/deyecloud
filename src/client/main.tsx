import { render } from "preact";
import App from "./App";
import { SIGNED_OUT } from "./api/http";
import { installReporter } from "./app/report";
import { installServiceWorker } from "./app/serviceWorker";
import { installUpdater } from "./app/update";
import { installAppearance } from "./state/appearance";
import { setRole } from "./state/session";
import "./styles/index.css";

installReporter();
installAppearance();
installUpdater();
installServiceWorker();
window.addEventListener(SIGNED_OUT, () => setRole("public"));

render(<App />, document.getElementById("root")!);
