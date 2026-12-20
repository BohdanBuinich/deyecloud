/* Who is looking: a resident, or the operator who entered the PIN on this device. The
   role is remembered on the device, so a page load asks the server nothing; the
   server's answer to an operator request is the truth, and a 401 signs the page out. */
import { signal } from "@preact/signals-core";

const KEY = "deye:role";
export type Role = "operator" | "public";

const storage = () => { try { return window.localStorage; } catch { return null; } };
const stored = (): Role => (storage()?.getItem(KEY) === "operator" ? "operator" : "public");

export const role = signal<Role>(typeof window === "undefined" ? "public" : stored());

export function setRole(next: Role): void {
  role.value = next;
  try { storage()?.setItem(KEY, next); } catch { /* the role then lasts until reload */ }
}
