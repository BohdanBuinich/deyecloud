/* Who is looking: a resident, or the operator who entered the PIN on this device. The
   role is remembered on the device, so a page load asks the server nothing; the
   server's answer to an operator request is the truth, and a 401 signs the page out. */
import { signal } from "@preact/signals";
import { STORAGE_KEYS } from "../../shared/page";
import { device } from "../app/storage";
import { forgetLoaded } from "./loaded";

type Role = "operator" | "public";

export const role = signal<Role>(device.get(STORAGE_KEYS.role) === "operator" ? "operator" : "public");

export function setRole(next: Role): void {
  if (next === "public") forgetLoaded();
  role.value = next;
  device.set(STORAGE_KEYS.role, next);
}
