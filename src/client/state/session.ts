/* Who is looking: a resident, or the operator who entered the PIN on this device. The
   role is remembered on the device, so a page load asks the server nothing; the
   server's answer to an operator request is the truth, and a 401 signs the page out. */
import { signal } from "@preact/signals";
import { device } from "../app/storage";
import { forgetLoaded } from "./loaded";

const KEY = "deye:role";
export type Role = "operator" | "public";

export const role = signal<Role>(device.get(KEY) === "operator" ? "operator" : "public");

export function setRole(next: Role): void {
  role.value = next;
  if (next === "public") forgetLoaded();
  device.set(KEY, next);
}
