/** fetch with a deadline that covers the body too. The timer is cleared as soon as the
 *  answer is read: a pending timer (as `AbortSignal.timeout` leaves) keeps a Durable
 *  Object's alarm running until it fires. */
export async function fetchWithin(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  ms: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`No answer within ${ms / 1000} s`)), ms);
  try {
    // A plain call: Workers reject `fetch` invoked as a method of another object.
    const res = await fetchFn(url, { ...init, signal: controller.signal });
    const body = await res.arrayBuffer();
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  } finally {
    clearTimeout(timer);
  }
}
