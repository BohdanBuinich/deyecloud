import { spawnSync } from "node:child_process";

function headCommit(): string {
  const git = spawnSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" });
  return git.status === 0 ? git.stdout.trim() : "nogit";
}

/** The id the app and the Worker of a build carry: UTC time to the minute, and the commit. */
export const buildId = (date = new Date(), commit = headCommit()): string =>
  `${date.toISOString().replace(/[-:]/g, "").slice(0, 13)}-${commit}`;
