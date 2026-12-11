// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Shared walker for a Playwright JSON report (--reporter=json) so the two skip-tracking
// gates don't each re-learn its suite -> spec -> test shape. `visit` runs for every test,
// receiving the test, its spec, and the trail of enclosing (non-empty) suite titles.

/**
 * @param {any[] | undefined} suites
 * @param {(test: any, spec: any, trail: string[]) => void} visit
 * @param {string[]} [trail]
 */
export function forEachTest(suites, visit, trail = []) {
  for (const suite of suites ?? []) {
    const path = suite.title ? [...trail, suite.title] : trail;
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        visit(test, spec, path);
      }
    }
    forEachTest(suite.suites, visit, path);
  }
}

/**
 * Folds a later `--last-failed` run into the first run's report, so the gates that read the
 * report see each test's final outcome. A test the later run passed becomes `flaky` (it ran,
 * and it needed a retry to pass); one it skipped or failed again takes that status. Specs are
 * matched by id, which Playwright derives from the file and the title.
 * @param {any} base the first run's report, changed in place
 * @param {any} retry the later run's report
 * @returns {string[]} the titles that passed only on this retry
 */
export function mergeRetry(base, retry) {
  /** @type {Map<string, any>} */
  const later = new Map();
  forEachTest(retry?.suites, (_test, spec) => later.set(spec.id, spec));
  /** @type {string[]} */
  const recovered = [];
  const seen = new Set();
  forEachTest(base?.suites, (_test, spec, trail) => {
    const again = later.get(spec.id);
    if (!again || seen.has(spec)) return;
    seen.add(spec);
    spec.tests = again.tests.map((/** @type {any} */ t) => {
      if (t.status !== "expected" && t.status !== "flaky") return t;
      recovered.push([...trail, spec.title].join(" › "));
      return { ...t, status: "flaky" };
    });
    spec.ok = again.ok;
  });
  return recovered;
}
