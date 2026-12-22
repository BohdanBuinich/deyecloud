/* Hashes and secret comparison. The relay script loads this in Node, so it imports only node:crypto. */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const sha256 = (text: string) => createHash("sha256").update(text);

export const sha256Hex = (text: string): string => sha256(text).digest("hex");
export const hmacHex = (key: string, message: string): string => createHmac("sha256", key).update(message).digest("hex");

/** Compares secrets without revealing where, or in what length, they differ. */
export const sameSecret = (a: string, b: string): boolean => timingSafeEqual(sha256(a).digest(), sha256(b).digest());

/** What the Worker shows the relay: derived from a secret both hold, so there is no other to keep. */
export const relayKey = (appSecret: string): string => sha256Hex(`deye-relay:${appSecret}`);
