// SPDX-License-Identifier: GPL-3.0-or-later
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = resolve(__dirname, "retry-later.mjs");

// Stands in for playwright: wipes its output dir at startup, then writes the report. The
// "walled" test passes from attempt PASS_FROM on; a --last-failed run leaves "healthy" out.
const FAKE_RUNNER = `
const fs = require("node:fs");
const attempt = Number(fs.existsSync("attempts") ? fs.readFileSync("attempts", "utf8") : 0) + 1;
fs.writeFileSync("attempts", String(attempt));
fs.rmSync("test-results", { recursive: true, force: true });
if (attempt === Number(process.env.CRASH_ON)) process.exit(1);
const passed = attempt >= Number(process.env.PASS_FROM);
const spec = (id, ok) => ({ id, title: id, ok, tests: [{ status: ok ? "expected" : "unexpected" }] });
const specs = [spec("walled", passed), ...(process.argv.includes("--last-failed") ? [] : [spec("healthy", true)])];
fs.mkdirSync("test-results");
fs.writeFileSync(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE, JSON.stringify({ suites: [{ title: "s", specs }] }));
process.exit(passed ? 0 : 1);
`;

describe("retry-later", () => {
  /** @type {string} */
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "retry-later-"));
    writeFileSync(join(dir, "runner.cjs"), FAKE_RUNNER);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** @param {Record<string, string>} env */
  const runScript = (env) => {
    const result = spawnSync(process.execPath, [SCRIPT, process.execPath, "runner.cjs"], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, E2E_RETRY_DELAYS_MIN: "0,0", PLAYWRIGHT_JSON_OUTPUT_FILE: "test-results/e2e.json", ...env },
    });
    const file = join(dir, "test-results/e2e.json");
    const report = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    const statuses = report && Object.fromEntries(report.suites[0].specs.map((/** @type {any} */ s) => [s.id, s.tests[0].status]));
    return { code: result.status, stdout: result.stdout, statuses };
  };

  it("keeps the first run's report when the retry wipes the output dir", () => {
    const { code, stdout, statuses } = runScript({ PASS_FROM: "2" });
    expect(code).toBe(0);
    expect(statuses).toEqual({ walled: "flaky", healthy: "expected" });
    expect(stdout).toContain("passed only on a delayed retry: s › walled");
  });

  it("carries the report across several retries", () => {
    expect(runScript({ PASS_FROM: "3" })).toMatchObject({ code: 0, statuses: { walled: "flaky", healthy: "expected" } });
  });

  it("stays red with a full report when every attempt fails", () => {
    expect(runScript({ PASS_FROM: "9" })).toMatchObject({ code: 1, statuses: { walled: "unexpected", healthy: "expected" } });
  });

  it("restores the report when a retry dies before writing its own", () => {
    expect(runScript({ PASS_FROM: "9", CRASH_ON: "3" })).toMatchObject({ code: 1, statuses: { walled: "unexpected", healthy: "expected" } });
  });
});
