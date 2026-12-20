/* What a dashboard may send over the live socket. The station answers PING with PONG by
   the runtime's auto-response, so a heartbeat never wakes it. */
export const PING = "ping";
export const PONG = "pong";
export const RESYNC = "resync";
