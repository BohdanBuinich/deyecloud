import { execFileSync } from "node:child_process";

function headCommit(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "nogit";
  } // built from an archive, not a checkout
}

/** The id the app and the Worker of a build carry: UTC time to the minute, and the commit. */
export const buildId = (date = new Date(), commit = headCommit()): string =>
  `${date.toISOString().replace(/[-:]/g, "").slice(0, 13)}-${commit}`;
