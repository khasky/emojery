// SPDX-License-Identifier: GPL-3.0-or-later
//
// Robustness of the REAL URL->target derivation against hostile and malformed
// input. Everything below runs through `deriveTargetFromUrl`, which pairs each
// adapter's own exported parser with its own exported `<site>TargetFromRef` -
// the same two functions a live scan calls.
//
// This file pins what must NEVER happen: a foreign authority deriving a live
// key, a throw, or a canonical URL pointing off-site.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { detectSupportedSite } from "../shared/sites";
import { HOSTILE_STRINGS } from "../test/hostile-inputs";
import { deriveTargetFromUrl, URL_DERIVABLE_SITES } from "./target-contract";
import { pathSegments } from "./url-target";

describe("pathSegments", () => {
  it("returns non-empty trimmed segments, ignoring leading/trailing slashes", () => {
    expect(pathSegments("/owner/repo")).toEqual(["owner", "repo"]);
    expect(pathSegments("/owner/repo/")).toEqual(["owner", "repo"]);
    expect(pathSegments("/")).toEqual([]);
    expect(pathSegments("/group/sub/project/-/issues")).toEqual(["group", "sub", "project", "-", "issues"]);
  });

  it("handles unicode path segments without throwing", () => {
    expect(pathSegments("/user/café/日本語/пост")).toEqual(["user", "café", "日本語", "пост"]);
  });

  it("handles an extremely long segment", () => {
    const seg = "x".repeat(10_000);
    expect(pathSegments(`/post/${seg}`)).toEqual(["post", seg]);
  });
});

// A URL whose AUTHORITY is not the site's. Each carries a path that WOULD parse
// as a valid target if the host went unchecked - so a green run here means the
// host gate, not the path regex, is what rejected it.
const FOREIGN_AUTHORITY = [
  ["plain foreign host, amazon path", "https://evil.example/dp/B00ZV9RDKK"],
  ["plain foreign host, github path", "https://evil.example/facebook/react"],
  ["site name as userinfo", "https://x.com@evil.example/Pirat_Nation/status/2058156237737295928"],
  ["site name as a subdomain label", "https://x.com.evil.example/Pirat_Nation/status/2058156237737295928"],
  // Cyrillic "х" (U+0445), not Latin "x".
  ["IDN homograph host", "https://х.com/Pirat_Nation/status/2058156237737295928"],
  ["fully-qualified trailing-dot host", "https://x.com./Pirat_Nation/status/2058156237737295928"],
  ["foreign host, instagram path", "https://evil.example/p/DYUhRl8OWQU/"],
  ["foreign host, reddit path", "https://evil.example/r/x/comments/1tezfl7/y/"],
  ["foreign host, youtube path", "https://evil.example/watch?v=Pjb7tRmjwag"],
  ["foreign host, threads path", "https://evil.example/@theromero/post/DYpmDeHjE1L"],
] as const;

describe("a foreign authority never derives a target", () => {
  for (const [label, url] of FOREIGN_AUTHORITY) {
    it(`${label}: ${url}`, () => {
      for (const site of URL_DERIVABLE_SITES) {
        expect(deriveTargetFromUrl(site, url), `${site} derived a target from a foreign authority`).toBeNull();
      }
    });
  }
});

// Malformed / attacker-shaped input that must be swallowed, never thrown on:
// the derivation runs on whatever a page hands it. The right-to-left override
// stays a unicode escape, never a raw bidi char: a literal one would render
// this line differently than it parses, in editors and in review.
const MALFORMED = [
  "",
  "not a url",
  "javascript:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "//x.com/Pirat_Nation/status/2058156237737295928",
  "https://",
  "https://x.com/\u202Ekcatta",
  `https://github.com/${"x".repeat(10_000)}/repo`,
  `https://x.com/a/status/${"9".repeat(10_000)}`,
  "https://www.instagram.com/p/\u0000/",
];

describe("malformed input is swallowed, never thrown", () => {
  for (const url of MALFORMED) {
    it(`does not throw on ${JSON.stringify(url).slice(0, 48)}`, () => {
      for (const site of URL_DERIVABLE_SITES) {
        expect(() => deriveTargetFromUrl(site, url)).not.toThrow();
      }
    });
  }
});

// The invariant that makes a derived target safe to store and link: whatever
// comes back, its canonical URL points at the site it claims. Runs over the
// hostile corpus AND the accepted vectors below, so a parser that ever starts
// echoing an attacker's host into `url` fails here.
describe("a derived canonical URL always belongs to its own site", () => {
  it("holds across every hostile and accepted vector", () => {
    const corpus = [...FOREIGN_AUTHORITY.map(([, url]) => url), ...MALFORMED, ...ACCEPTED.map(([, url]) => url)];
    for (const url of corpus) {
      for (const site of URL_DERIVABLE_SITES) {
        const target = deriveTargetFromUrl(site, url);
        if (!target) continue;
        const host = new URL(target.url).hostname;
        expect(detectSupportedSite(host), `${site}: derived URL ${target.url} points at a host outside the registry`).toBe(site);
      }
    }
  });
});

// Shapes that LOOK hostile but are legitimate, with the id they must produce.
// Hardcoded from the URL spec's normalization rules, not recomputed from the
// input - a mirror assertion here would pass against a broken parser too.
const ACCEPTED: ReadonlyArray<readonly [site: (typeof URL_DERIVABLE_SITES)[number], url: string, targetId: string]> = [
  ["x", "https://X.COM/Pirat_Nation/status/2058156237737295928", "2058156237737295928"],
  ["x", "https://x.com:443/Pirat_Nation/status/2058156237737295928", "2058156237737295928"],
  // Regional storefronts are run hosts (SUPPORTED_SITES hostRegex); only the id
  // is contractual, so the canonical URL normalizes to .com.
  ["amazon", "https://www.amazon.co.uk/dp/B00ZV9RDKK", "B00ZV9RDKK"],
  ["amazon", "https://www.amazon.nl/dp/B00ZV9RDKK", "B00ZV9RDKK"],
  ["amazon", "https://smile.amazon.com/dp/B00ZV9RDKK", "B00ZV9RDKK"],
];

describe("legitimate URL variants still derive", () => {
  for (const [site, url, targetId] of ACCEPTED) {
    it(`${site}: ${url}`, () => {
      expect(deriveTargetFromUrl(site, url)?.targetId).toBe(targetId);
    });
  }
});

// The original intent of this file, now aimed at shipped code: a long query
// tail, a hash, unicode and tracking junk are canonicalization noise - they must
// not perturb the id, and re-deriving must be byte-identical.
const NOISE = `?${"a=1&".repeat(2_000)}q=café&emoji=🔥&utm_source=x#日本語-section`;
const NOISY: ReadonlyArray<readonly [site: (typeof URL_DERIVABLE_SITES)[number], url: string, targetId: string]> = [
  ["x", `https://x.com/Pirat_Nation/status/2058156237737295928${NOISE}`, "2058156237737295928"],
  ["youtube", `https://www.youtube.com/watch?v=Pjb7tRmjwag&${"a=1&".repeat(2_000)}q=café#日本語`, "Pjb7tRmjwag"],
  ["reddit", `https://www.reddit.com/r/coolgithubprojects/comments/1tezfl7/open_source_palantir_on_git/${NOISE}`, "t3_1tezfl7"],
  ["instagram", `https://www.instagram.com/p/DYUhRl8OWQU/${NOISE}`, "DYUhRl8OWQU"],
  ["threads", `https://www.threads.com/@theromero/post/DYpmDeHjE1L${NOISE}`, "DYpmDeHjE1L"],
  ["github", `https://github.com/facebook/react${NOISE}`, "facebook/react"],
  ["amazon", `https://www.amazon.com/dp/B00ZV9RDKK${NOISE}`, "B00ZV9RDKK"],
];

describe("a long query / hash / unicode tail does not perturb the key", () => {
  for (const [site, url, targetId] of NOISY) {
    it(`${site}: strips the tail and re-derives identically`, () => {
      const first = deriveTargetFromUrl(site, url);
      expect(first?.targetId).toBe(targetId);
      expect(first).toEqual(deriveTargetFromUrl(site, url));
      // The canonical URL it emits must itself be tail-free (it is what a vote
      // stores), so re-deriving from it lands on the same target.
      expect(first && deriveTargetFromUrl(site, first.url)).toEqual(first);
    });
  }
});

// The same three invariants the tables above pin by example, restated as rules and pointed at
// input nobody wrote down: strings assembled from the accepted vectors, the hostile corpus and
// fast-check's own generator. A table can only fail on a vector someone thought to add.
describe("the derivation holds for URLs nobody wrote down", () => {
  const pieces = [...ACCEPTED.map(([, url]) => url), ...NOISY.map(([, url]) => url), ...FOREIGN_AUTHORITY.map(([, url]) => url), ...MALFORMED.filter((u): u is string => typeof u === "string"), ...HOSTILE_STRINGS];

  // Two pieces spliced at a random point: how a real mangled URL arrives - a valid prefix
  // wearing someone else's tail, or an authority smuggled into a path.
  const spliced = fc.tuple(fc.constantFrom(...pieces), fc.constantFrom(...pieces), fc.nat({ max: 120 })).map(([left, right, cut]) => left.slice(0, cut) + right);

  it("never throws, and never derives a target pointing off its own site", async () => {
    // Independent URL and site draws can all miss. fast-check counts examples toward numRuns.
    const examples = [...ACCEPTED, ...NOISY].map(([site, url]): [string, typeof site] => [url, site]);
    let derived = 0;
    await fc.assert(
      fc.property(fc.oneof(spliced, fc.constantFrom(...pieces), fc.webUrl(), fc.string()), fc.constantFrom(...URL_DERIVABLE_SITES), (url, site) => {
        const target = deriveTargetFromUrl(site, url);
        if (!target) return;
        derived += 1;
        expect(target.targetId.length, `empty id from ${url}`).toBeGreaterThan(0);
        expect(detectSupportedSite(new URL(target.url).hostname), `${site}: derived URL ${target.url} points off-site`).toBe(site);
        // Idempotent: the canonical URL is what gets stored, so deriving from it again has to
        // land on the same target or a stored key drifts from the one a re-mount computes.
        expect(deriveTargetFromUrl(site, target.url)).toEqual(target);
      }),
      { examples, numRuns: 1000 + examples.length },
    );
    expect(derived, "no URL derived a target - the invariants were never exercised").toBeGreaterThan(0);
  });
});
