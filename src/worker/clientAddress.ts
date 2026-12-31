/** The address Cloudflare saw the request come from. It is only ever a key, never stored or logged as it is. */
export const clientAddress = (request: Request): string => request.headers.get("CF-Connecting-IP") ?? "unknown";
