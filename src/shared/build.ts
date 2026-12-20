/* Which build this code belongs to. Vite stamps the same id into the app and the Worker,
   so each side can tell when the other is a different deploy. */
declare const __APP_BUILD__: string | undefined;

export const BUILD: string = typeof __APP_BUILD__ === "string" ? __APP_BUILD__ : "dev";

/** The response header that carries the server's build. */
export const BUILD_HEADER = "X-App-Build";
