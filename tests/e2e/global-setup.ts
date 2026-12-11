import { execFileSync } from "node:child_process";

/** Builds the single-file phone preview so the CSP regression test runs the current code. */
export default function globalSetup() {
  execFileSync(process.execPath, ["scripts/preview/build.mjs"], { stdio: "inherit" });
}
