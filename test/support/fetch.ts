/* Reading what code under test passed to fetch. */
export const urlOf = (u: string | URL | Request) => (typeof u === "string" ? u : u instanceof Request ? u.url : u.href);
export const bodyOf = (init?: RequestInit) => (typeof init?.body === "string" ? init.body : "");
