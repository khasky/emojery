#!/usr/bin/env node
// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Runs a Playwright command and, when it fails, runs only the failed tests again after a pause
// (2, then 5, then 10 minutes by default). Playwright's own retries come seconds apart, which a
// live site's anti-bot state outlasts: a page served empty to the runner is still empty on the
// immediate retry. A real DOM change fails every attempt and still turns the run red, only later.
//
//   node scripts/retry-later.mjs xvfb-run -a pnpm exec playwright test ... --reporter=list,json
//
// E2E_RETRY_DELAYS_MIN overrides the pauses ("2,5,10"; "" disables the retries). Each retry
// writes its JSON report beside PLAYWRIGHT_JSON_OUTPUT_FILE and is folded into that file, so the
// skip gates after this step read each test's final outcome.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { mergeRetry } from "./lib/playwright-report.mjs";

const [cmd, ...args] = process.argv.slice(2);
if (!cmd) {
  console.error("usage: node scripts/retry-later.mjs <command> [args...]");
  process.exit(2);
}
const delays = (process.env.E2E_RETRY_DELAYS_MIN ?? "2,5,10")
  .split(",")
  .filter((s) => s.trim() !== "")
  .map(Number)
  .filter((n) => Number.isFinite(n) && n >= 0);
const report = process.env.PLAYWRIGHT_JSON_OUTPUT_FILE;

/** @param {string[]} extra @param {Record<string, string>} env */
const run = (extra, env) => spawnSync(cmd, [...args, ...extra], { stdio: "inherit", env: { ...process.env, ...env } }).status ?? 1;

let code = run([], {});
// Held in memory across the retries: playwright wipes its output dir at startup, and the report
// lives in that dir, so a retry deletes the file it is to be folded into.
let merged = report && existsSync(report) ? readFileSync(report, "utf8") : undefined;
/** @type {string[]} */
const recovered = [];
for (let i = 0; code !== 0 && i < delays.length; i++) {
  console.log(`::notice::retry-later: attempt ${i + 1} failed; running the failed tests again in ${delays[i]} min`);
  await sleep(delays[i] * 60_000);
  const out = report ? report.replace(/(\.json)?$/, `.retry${i + 1}.json`) : undefined;
  if (out && existsSync(out)) writeFileSync(out, "");
  code = run(["--last-failed"], out ? { PLAYWRIGHT_JSON_OUTPUT_FILE: out } : {});
  if (report && out && merged !== undefined) {
    try {
      const base = JSON.parse(merged);
      recovered.push(...mergeRetry(base, JSON.parse(readFileSync(out, "utf8"))));
      merged = JSON.stringify(base);
    } catch (e) {
      console.log(`::warning::retry-later: could not fold ${out} into ${report}: ${e instanceof Error ? e.message : String(e)}`);
    }
    mkdirSync(dirname(report), { recursive: true });
    writeFileSync(report, merged);
  }
}
// A pass that needed a pause is green, but a site that needs one every day is drifting into a
// wall: the notice keeps that visible in the run summary.
for (const title of recovered) console.log(`::notice::retry-later: passed only on a delayed retry: ${title}`);
process.exit(code);
