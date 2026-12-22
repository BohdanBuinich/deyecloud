import { render } from "preact";
import App from "./App";
import { SIGNED_OUT } from "./api/http";
import { installReporter } from "./app/report";
import { installServiceWorker } from "./app/serviceWorker";
import { installAppearance } from "./state/appearance";
import { setRole } from "./state/session";
import "./styles/index.css";

installReporter();
installAppearance();
installServiceWorker();
window.addEventListener(SIGNED_OUT, () => setRole("public"));

render(<App />, document.getElementById("root")!);
