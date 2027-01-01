// SPDX-License-Identifier: GPL-3.0-or-later
import { SITE_NAMES } from "@emojery/shared/sites";
import { describe, expect, it } from "vitest";
import vectors from "../adapters/__data__/target-vectors.json";
import { NOTE_MAX, REACTION_BYTES_MAX, type RuntimeMessage } from "../shared/messages";
import { PROVIDER_ID_MAX } from "../shared/oidc-providers";
import { ALL_SITES } from "../shared/sites";
import { CONTENT_SCRIPT_MESSAGE_TYPES, EXTENSION_PAGE_MESSAGE_TYPES, FETCH_LIMIT_MAX, HISTORY_PAGE_LIMIT_MAX, HISTORY_QUERY_MAX, isExtensionPageSender, isTrustedSender, MESSAGE_TYPES, parseRuntimeMessage, TARGET_COUNT_MAX } from "./message-guard";

const RUNTIME_ID = "abcdefghijklmnopabcdefghijklmnop";
const EXT_BASE = `chrome-extension://${RUNTIME_ID}/`;

// Exactly one over the limit: the boundary itself is what every rejection case
// below probes, so the string is derived from the guard's own constant.
const overLimit = (max: number): string => "x".repeat(max + 1);

function sender(overrides: Partial<chrome.runtime.MessageSender> = {}): chrome.runtime.MessageSender {
  return { id: RUNTIME_ID, ...overrides } as chrome.runtime.MessageSender;
}

// A tab-bound sender, as Chrome populates for content-script messages.
function tabSender(overrides: Partial<chrome.runtime.MessageSender> = {}): chrome.runtime.MessageSender {
  return sender({
    tab: { id: 7 } as chrome.tabs.Tab,
    url: "https://github.com/owner/repo",
    ...overrides,
  });
}

// An extension-page sender (popup, or auth.html running in a tab).
function pageSender(overrides: Partial<chrome.runtime.MessageSender> = {}): chrome.runtime.MessageSender {
  return sender({ url: `${EXT_BASE}popup.html`, ...overrides });
}

// Taken from the guard, never retyped: a copy of these lists drops whatever it forgets out of
// every loop below, and the run stays green with that type never once carried across the
// boundary. Shared = accepted from either sender, so it is the remainder by construction.
const CONTENT_SCRIPT_TYPES: RuntimeMessage["type"][] = [...CONTENT_SCRIPT_MESSAGE_TYPES];

const EXTENSION_PAGE_TYPES: RuntimeMessage["type"][] = [...EXTENSION_PAGE_MESSAGE_TYPES];

// Spelled out, unlike the two above: these are the types the guard accepts from ANY sender,
// so the list is a claim about what may go ungated, not a copy of one. The case below holds
// it to the guard's own accept-list, which is what stops a new type from landing here by
// default.
const SHARED_TYPES: RuntimeMessage["type"][] = ["auth:status", "auth:openTab"];

describe("count reads across supported sites", () => {
  const targets = [
    ...vectors.urlDerivable,
    // These adapters also need page data, so the URL vectors cannot supply their IDs.
    { site: "facebook", targetId: "1234567890", url: "https://www.facebook.com/zuck/posts/1234567890" },
    { site: "gitlab", targetId: "gitlab-org/gitlab", url: "https://gitlab.com/gitlab-org/gitlab" },
  ];

  it("covers every active site and matches the installed target rules", () => {
    expect(new Set(targets.map(({ site }) => site))).toEqual(new Set(ALL_SITES));
    expect(new Set(SITE_NAMES)).toEqual(new Set(ALL_SITES));
  });

  it.each(targets)("accepts initial and recurring reads for $site/$targetId", ({ site, targetId, url }) => {
    const target = { site, targetId, url };
    const from = tabSender({ url });
    const initial = { type: "fetchCount", target };
    expect(parseRuntimeMessage(initial, from, RUNTIME_ID, EXT_BASE)).toEqual(initial);
    for (const resume of [false, true]) {
      const poll = { type: "pollCounts", targets: [target], resume };
      expect(parseRuntimeMessage(poll, from, RUNTIME_ID, EXT_BASE)).toEqual(poll);
    }
  });
});

it("accepts only a bounded set of distinct targets from the tab's own site for polling", () => {
  const first = { site: "github", targetId: "owner/repo", url: "https://github.com/owner/repo" };
  const parse = (targets: unknown[]) => parseRuntimeMessage({ type: "pollCounts", resume: false, targets }, tabSender(), RUNTIME_ID, EXT_BASE);
  const full = Array.from({ length: 12 }, (_, i) => ({ ...first, targetId: `owner/repo${i}` }));
  expect(parse(full)).toEqual({ type: "pollCounts", targets: full, resume: false });
  for (const invalid of [[], [first, first], [...full, first], [first, { ...first, targetId: "bad" }], [first, { site: "x", targetId: "123", url: "https://x.com/i/status/123" }]]) {
    expect(parse(invalid)).toBeNull();
  }
});

describe("isTrustedSender", () => {
  it("classifies every type the guard accepts", () => {
    // The loops below are only exhaustive while this holds. An accepted type that belongs to
    // no group is one no case carries across the boundary - and since the two gated sets come
    // from the guard itself, the only way to reach that state is a type accepted with no gate
    // at all, which has to be argued for in SHARED_TYPES rather than defaulted into.
    expect(new Set([...CONTENT_SCRIPT_TYPES, ...EXTENSION_PAGE_TYPES, ...SHARED_TYPES])).toEqual(new Set(MESSAGE_TYPES));
  });

  it("rejects any message whose sender is a different extension", () => {
    for (const type of [...CONTENT_SCRIPT_TYPES, ...EXTENSION_PAGE_TYPES, ...SHARED_TYPES]) {
      expect(isTrustedSender(type, tabSender({ id: "someoneelse" }), RUNTIME_ID, EXT_BASE)).toBe(false);
    }
  });

  it("rejects a message with no sender id (foreign / untrusted origin)", () => {
    const noId = {} as chrome.runtime.MessageSender;
    expect(isTrustedSender("vote", noId, RUNTIME_ID, EXT_BASE)).toBe(false);
    expect(isTrustedSender("report", noId, RUNTIME_ID, EXT_BASE)).toBe(false);
  });

  it("accepts content-script messages only when tab-bound", () => {
    for (const type of CONTENT_SCRIPT_TYPES) {
      expect(isTrustedSender(type, tabSender(), RUNTIME_ID, EXT_BASE)).toBe(true);
      // Same extension but no tab, so it looks like a forged page-to-worker message.
      expect(isTrustedSender(type, sender(), RUNTIME_ID, EXT_BASE)).toBe(false);
    }
  });

  it("treats a tab without an id as not tab-bound", () => {
    const tablessTab = sender({ tab: {} as chrome.tabs.Tab });
    expect(isTrustedSender("vote", tablessTab, RUNTIME_ID, EXT_BASE)).toBe(false);
  });

  it("accepts extension-page messages from the popup (no tab)", () => {
    for (const type of EXTENSION_PAGE_TYPES) {
      expect(isTrustedSender(type, pageSender(), RUNTIME_ID, EXT_BASE)).toBe(true);
    }
  });

  it("accepts extension-page messages from an extension page opened in a tab", () => {
    const authTab = pageSender({
      tab: { id: 7 } as chrome.tabs.Tab,
      url: `${EXT_BASE}auth.html`,
    });
    for (const type of EXTENSION_PAGE_TYPES) {
      expect(isTrustedSender(type, authTab, RUNTIME_ID, EXT_BASE)).toBe(true);
    }
  });

  it("rejects extension-page messages from content-script (web-page) senders", () => {
    for (const type of EXTENSION_PAGE_TYPES) {
      expect(isTrustedSender(type, tabSender(), RUNTIME_ID, EXT_BASE)).toBe(false);
      expect(isTrustedSender(type, sender(), RUNTIME_ID, EXT_BASE)).toBe(false);
    }
  });

  it("accepts shared types from both content scripts and extension pages", () => {
    for (const type of SHARED_TYPES) {
      expect(isTrustedSender(type, tabSender(), RUNTIME_ID, EXT_BASE)).toBe(true);
      expect(isTrustedSender(type, pageSender(), RUNTIME_ID, EXT_BASE)).toBe(true);
    }
  });
});

// A web page controls its own URL - path, query and fragment - and the content script the
// extension injects into a supported site messages with THAT url as `sender.url`. So a page
// can put the extension's own base anywhere but the front, and a check that only looked
// for the base somewhere in the string would hand it the extension-page types: `report`,
// the history store, and the sign-in that CREATES a credential.
describe("isExtensionPageSender is anchored at the start of the URL", () => {
  const smuggled = [
    `https://www.facebook.com/watch/?u=${EXT_BASE}popup.html`,
    `https://github.com/owner/repo#${EXT_BASE}`,
    `https://x.com/${EXT_BASE}`,
    // The base as an origin-lookalike host, so even the scheme reads right mid-string.
    `https://evil.example/redirect?to=${EXT_BASE}auth.html`,
  ];

  it("rejects a web URL that merely contains the extension base", () => {
    for (const url of smuggled) {
      expect(isExtensionPageSender(sender({ url }), EXT_BASE), url).toBe(false);
    }
  });

  it("keeps the sign-in exchange out of reach of such a sender", () => {
    for (const url of smuggled) {
      for (const type of EXTENSION_PAGE_TYPES) {
        expect(isTrustedSender(type, sender({ url, tab: { id: 7 } as chrome.tabs.Tab }), RUNTIME_ID, EXT_BASE), `${type} <- ${url}`).toBe(false);
      }
    }
  });

  it("still accepts a real extension page under the base", () => {
    expect(isExtensionPageSender(sender({ url: `${EXT_BASE}popup.html` }), EXT_BASE)).toBe(true);
    expect(isExtensionPageSender(sender({ url: `${EXT_BASE}auth.html?flow=signin` }), EXT_BASE)).toBe(true);
  });

  // Another extension's page, whose id shares a prefix with ours only after the `://`.
  it("rejects a page hosted by a different extension id", () => {
    expect(isExtensionPageSender(sender({ url: "chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba/popup.html" }), EXT_BASE)).toBe(false);
  });

  it("trusts nobody when the base URL is unknown", () => {
    // getURL("") is empty in a context without a runtime id; an empty prefix matches
    // every string, so the length check is what stops a blanket accept.
    expect(isExtensionPageSender(sender({ url: `${EXT_BASE}popup.html` }), "")).toBe(false);
    expect(isExtensionPageSender(sender({ url: "https://www.facebook.com/" }), "")).toBe(false);
  });

  it("rejects a sender with no URL at all", () => {
    expect(isExtensionPageSender(sender(), EXT_BASE)).toBe(false);
  });
});

// The JWT (and the provider the account signed in through) must never reach a web
// page or content script. The `auth:status` reply is the one place identity could
// leak. This half locks the predicate the handler gates the provider on; the
// handler's own reply is asserted behaviorally in message-router.test.ts ("the
// auth:status handler gates the provider and never returns the JWT").
describe("auth:status identity isolation", () => {
  it("withholds the provider from a content-script sender, allows it only from an extension page", () => {
    expect(isExtensionPageSender(tabSender(), EXT_BASE)).toBe(false);
    expect(isExtensionPageSender(pageSender(), EXT_BASE)).toBe(true);
    // An extension-id-shaped url that isn't the real base must not count as a page.
    expect(isExtensionPageSender(sender({ url: "chrome-extension://someoneelse/popup.html" }), EXT_BASE)).toBe(false);
    // Empty base (unknown extension origin) never grants the provider.
    expect(isExtensionPageSender(pageSender(), "")).toBe(false);
  });
});

describe("parseRuntimeMessage", () => {
  const target = {
    site: "github",
    targetId: "owner/repo/issues/1",
    url: "https://github.com/owner/repo/issues/1",
  };

  it("accepts a valid content-script vote message", () => {
    expect(
      parseRuntimeMessage(
        {
          type: "vote",
          target,
          reaction: "👍",
          prevReaction: null,
          lang: "en_US",
        },
        tabSender(),
        RUNTIME_ID,
        EXT_BASE,
      ),
    ).toEqual({
      type: "vote",
      target,
      reaction: "👍",
      prevReaction: null,
      lang: "en-US",
    });
  });

  it("rejects content-script payloads without a tab-bound sender", () => {
    expect(parseRuntimeMessage({ type: "fetchCount", target, limit: 10 }, sender(), RUNTIME_ID, EXT_BASE)).toBeNull();
  });

  it("rejects unknown message types before routing", () => {
    expect(parseRuntimeMessage({ type: "debug:dump" }, sender(), RUNTIME_ID, EXT_BASE)).toBeNull();
  });

  it("accepts a history page request with and without paging fields", () => {
    expect(parseRuntimeMessage({ type: "history:page" }, pageSender(), RUNTIME_ID, EXT_BASE)).toEqual({ type: "history:page" });
    expect(parseRuntimeMessage({ type: "history:page", cursor: 42, limit: 100, query: "facebook" }, pageSender(), RUNTIME_ID, EXT_BASE)).toEqual({ type: "history:page", cursor: 42, limit: 100, query: "facebook" });
  });

  it("rejects malformed history paging fields", () => {
    expect(parseRuntimeMessage({ type: "history:page", cursor: 0 }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    expect(parseRuntimeMessage({ type: "history:page", cursor: 1.5 }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    expect(parseRuntimeMessage({ type: "history:page", limit: 0 }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    expect(parseRuntimeMessage({ type: "history:page", limit: HISTORY_PAGE_LIMIT_MAX + 1 }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    expect(parseRuntimeMessage({ type: "history:page", query: 7 }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    expect(parseRuntimeMessage({ type: "history:page", query: overLimit(HISTORY_QUERY_MAX) }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
  });

  it("rejects unsupported sites and non-https target URLs", () => {
    expect(
      parseRuntimeMessage(
        {
          type: "fetchCount",
          target: { ...target, site: "bank" },
        },
        tabSender(),
        RUNTIME_ID,
        EXT_BASE,
      ),
    ).toBeNull();
    expect(
      parseRuntimeMessage(
        {
          type: "fetchCount",
          target: { ...target, url: "javascript:alert(1)" },
        },
        tabSender(),
        RUNTIME_ID,
        EXT_BASE,
      ),
    ).toBeNull();
    expect(
      parseRuntimeMessage(
        {
          type: "fetchCount",
          target: { ...target, url: "http://github.com/owner/repo/issues/1" },
        },
        tabSender(),
        RUNTIME_ID,
        EXT_BASE,
      ),
    ).toBeNull();
  });

  it("rejects malformed reactions and out-of-range fetch limits", () => {
    expect(
      parseRuntimeMessage(
        {
          type: "vote",
          target,
          reaction: overLimit(REACTION_BYTES_MAX),
          prevReaction: null,
        },
        tabSender(),
        RUNTIME_ID,
        EXT_BASE,
      ),
    ).toBeNull();
    expect(parseRuntimeMessage({ type: "fetchCount", target, limit: FETCH_LIMIT_MAX + 1 }, tabSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
  });

  // A padded emoji is a distinct key everywhere downstream (vote body, history,
  // recents, own-reaction clear), and the History facet chips only ever match the
  // trimmed form - so the trim has to happen at the boundary.
  it("normalizes a padded reaction to the trimmed emoji", () => {
    expect(parseRuntimeMessage({ type: "vote", target, reaction: " 👍 ", prevReaction: "\t❤️\n" }, tabSender(), RUNTIME_ID, EXT_BASE)).toMatchObject({ reaction: "👍", prevReaction: "❤️" });
  });

  it("accepts valid report messages but rejects oversized notes", () => {
    expect(
      parseRuntimeMessage(
        {
          type: "report",
          site: "github",
          host: "github.com",
          url: "https://github.com/owner/repo/issues/1",
          targetCount: 1,
          note: "broken placement",
        },
        pageSender(),
        RUNTIME_ID,
        EXT_BASE,
      ),
    ).toMatchObject({ type: "report", note: "broken placement" });
    expect(
      parseRuntimeMessage(
        {
          type: "report",
          site: "github",
          host: "github.com",
          url: "https://github.com/owner/repo/issues/1",
          targetCount: 1,
          note: overLimit(NOTE_MAX),
        },
        pageSender(),
        RUNTIME_ID,
        EXT_BASE,
      ),
    ).toBeNull();
  });

  it("validates ui injection counters", () => {
    expect(parseRuntimeMessage({ type: "ui:injected", targetCount: 2 }, tabSender(), RUNTIME_ID, EXT_BASE)).toEqual({ type: "ui:injected", targetCount: 2 });
    // The badge count is the whole payload: a target the router never reads must not ride along.
    expect(parseRuntimeMessage({ type: "ui:injected", targetCount: 2, target }, tabSender(), RUNTIME_ID, EXT_BASE)).toEqual({ type: "ui:injected", targetCount: 2 });
    expect(parseRuntimeMessage({ type: "ui:injected", targetCount: TARGET_COUNT_MAX + 1 }, tabSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
  });

  it("accepts history facet fields and a stats request", () => {
    expect(parseRuntimeMessage({ type: "history:page", site: "github", emoji: "❤️", since: 1000 }, pageSender(), RUNTIME_ID, EXT_BASE)).toEqual({ type: "history:page", site: "github", emoji: "❤️", since: 1000 });
    expect(parseRuntimeMessage({ type: "history:page", site: "bank" }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    expect(parseRuntimeMessage({ type: "history:page", since: -1 }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    expect(parseRuntimeMessage({ type: "history:stats" }, pageSender(), RUNTIME_ID, EXT_BASE)).toEqual({ type: "history:stats" });
    // The aggregates take the same facets as the page, under the same bounds - they have to,
    // or the facet bar's counts stop answering for the list the page returns.
    expect(parseRuntimeMessage({ type: "history:stats", site: "github", emoji: "❤️", since: 1000, query: "repo" }, pageSender(), RUNTIME_ID, EXT_BASE)).toEqual({ type: "history:stats", site: "github", emoji: "❤️", since: 1000, query: "repo" });
    expect(parseRuntimeMessage({ type: "history:stats", site: "bank" }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    expect(parseRuntimeMessage({ type: "history:stats", since: -1 }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
  });

  it("leaves rows of a retired site out of an import and keeps the rest", () => {
    const row = { site: "github", targetId: "khasky/emojery", targetUrl: "https://github.com/khasky/emojery", reaction: "🔥", ts: 1 };
    const retired = { site: "minds", targetId: "1", targetUrl: "https://www.minds.com/newsfeed/1", reaction: "🔥", ts: 1 };
    expect(parseRuntimeMessage({ type: "history:import", rows: [retired, row] }, pageSender(), RUNTIME_ID, EXT_BASE)).toEqual({ type: "history:import", rows: [row] });
  });

  it("accepts a valid history import and rejects any malformed row", () => {
    const row = { site: "github", targetId: "owner/repo/issues/1", targetUrl: "https://github.com/owner/repo/issues/1", reaction: "❤️", ts: 1000, action: "add" };
    expect(parseRuntimeMessage({ type: "history:import", rows: [row] }, pageSender(), RUNTIME_ID, EXT_BASE)).toEqual({ type: "history:import", rows: [row] });
    const noAction = { site: "github", targetId: "x", targetUrl: "https://github.com/x", reaction: "🔥", ts: 5 };
    expect(parseRuntimeMessage({ type: "history:import", rows: [noAction] }, pageSender(), RUNTIME_ID, EXT_BASE)).toEqual({ type: "history:import", rows: [noAction] });
    // One bad row rejects the whole import: missing ts, bad action, non-https, non-array.
    expect(parseRuntimeMessage({ type: "history:import", rows: [row, { site: "github", targetId: "x", targetUrl: "https://github.com/x", reaction: "❤️" }] }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    expect(parseRuntimeMessage({ type: "history:import", rows: [{ ...row, action: "sideways" }] }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    expect(parseRuntimeMessage({ type: "history:import", rows: [{ ...row, targetUrl: "http://github.com/x" }] }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    // An import file is the one target URL the adapters never produced: a row
    // pointing off-site would render as a GitHub-labelled link to anywhere.
    expect(parseRuntimeMessage({ type: "history:import", rows: [{ ...row, targetUrl: "https://evil.example/x" }] }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    // A parse-only host (bare facebook.com) still imports - older exports carry it.
    const bareHostRow = { site: "facebook", targetId: "post:1", targetUrl: "https://facebook.com/zuck/posts/1", reaction: "❤️", ts: 1000 };
    expect(parseRuntimeMessage({ type: "history:import", rows: [bareHostRow] }, pageSender(), RUNTIME_ID, EXT_BASE)).toEqual({ type: "history:import", rows: [bareHostRow] });
    expect(parseRuntimeMessage({ type: "history:import", rows: [{ ...row, site: "bank" }] }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    expect(parseRuntimeMessage({ type: "history:import", rows: "nope" }, pageSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
  });

  // Each content script runs on exactly one site, so a target naming a different
  // one can only come from a sender speaking outside its own frame.
  it("rejects a target claiming a site the sender does not run on", () => {
    const redditTarget = { site: "reddit", targetId: "t3_abc", url: "https://www.reddit.com/r/x/comments/abc/" };
    const redditSender = tabSender({ url: "https://www.reddit.com/r/x/comments/abc/" });
    for (const type of ["vote", "fetchCount"] as const) {
      const payload = { type, target: redditTarget, reaction: "👍", prevReaction: null };
      // Default tabSender() is a github frame - the mismatch must reject.
      expect(parseRuntimeMessage(payload, tabSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
      // The identical payload from the matching frame goes through.
      expect(parseRuntimeMessage(payload, redditSender, RUNTIME_ID, EXT_BASE)).toMatchObject({ type, target: redditTarget });
    }
  });

  // The adapters only ever emit a canonical on-site URL, so an off-site one can
  // only come from a sender that built the message itself.
  it("rejects a target URL hosted off the claimed site", () => {
    for (const type of ["vote", "fetchCount"] as const) {
      const payload = { type, target: { ...target, url: "https://evil.example/owner/repo" }, reaction: "👍", prevReaction: null };
      expect(parseRuntimeMessage(payload, tabSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    }
  });

  it("rejects a target-bearing message whose sender frame has no readable supported host", () => {
    expect(parseRuntimeMessage({ type: "fetchCount", target }, tabSender({ url: "https://not-a-supported-site.example/x" }), RUNTIME_ID, EXT_BASE)).toBeNull();
    // A tab-bound sender Chrome populated no url for.
    const urlless = sender({ tab: { id: 7 } as chrome.tabs.Tab });
    expect(parseRuntimeMessage({ type: "fetchCount", target }, urlless, RUNTIME_ID, EXT_BASE)).toBeNull();
  });

  it("rejects history import/export/stats and the queue snapshot from a content-script sender", () => {
    for (const type of ["history:stats", "history:export", "history:import", "queue:snapshot"] as const) {
      expect(parseRuntimeMessage({ type, rows: [] }, tabSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    }
  });

  // The sign-in is the one exchange that creates a session (it opens the browser's
  // identity window), so the sender gate matters more here than anywhere else: a
  // compromised content script that could drive it would be starting sign-ins at will.
  it("accepts the sign-in and the provider list from the auth page and refuses them from a content script", () => {
    const authPage = pageSender({ url: `${EXT_BASE}auth.html` });
    expect(parseRuntimeMessage({ type: "auth:signIn", provider: "google" }, authPage, RUNTIME_ID, EXT_BASE)).toEqual({ type: "auth:signIn", provider: "google" });
    expect(parseRuntimeMessage({ type: "auth:providers" }, authPage, RUNTIME_ID, EXT_BASE)).toEqual({ type: "auth:providers" });

    expect(parseRuntimeMessage({ type: "auth:signIn", provider: "google" }, tabSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
    expect(parseRuntimeMessage({ type: "auth:providers" }, tabSender(), RUNTIME_ID, EXT_BASE)).toBeNull();
  });

  // The id is spliced into the URL the identity window opens, so it is held to the
  // API's own slug shape rather than to a length alone.
  it("holds the provider id to a bounded lowercase slug", () => {
    const authPage = pageSender({ url: `${EXT_BASE}auth.html` });
    const reject = (raw: unknown) => expect(parseRuntimeMessage(raw, authPage, RUNTIME_ID, EXT_BASE)).toBeNull();

    reject({ type: "auth:signIn" });
    reject({ type: "auth:signIn", provider: "" });
    reject({ type: "auth:signIn", provider: "Google" });
    reject({ type: "auth:signIn", provider: "google&redirect=x" });
    reject({ type: "auth:signIn", provider: " google" });
    reject({ type: "auth:signIn", provider: 42 });
    reject({ type: "auth:signIn", provider: "a".repeat(PROVIDER_ID_MAX + 1) });
    expect(parseRuntimeMessage({ type: "auth:signIn", provider: "a".repeat(PROVIDER_ID_MAX) }, authPage, RUNTIME_ID, EXT_BASE)).toEqual({ type: "auth:signIn", provider: "a".repeat(PROVIDER_ID_MAX) });
  });

  // The account picker rides on a boolean that must survive as a boolean: the flag
  // goes into the provider's URL, and anything truthy-but-not-true reaching the
  // background would make a sign-in take a route the page never asked for.
  it("carries the account picker only for a literal true", () => {
    const authPage = pageSender({ url: `${EXT_BASE}auth.html` });
    const parse = (raw: unknown) => parseRuntimeMessage(raw, authPage, RUNTIME_ID, EXT_BASE);

    expect(parse({ type: "auth:signIn", provider: "google", chooser: true })).toEqual({ type: "auth:signIn", provider: "google", chooser: true });
    for (const chooser of [false, "true", 1, "1", null, {}]) {
      expect(parse({ type: "auth:signIn", provider: "google", chooser })).toEqual({ type: "auth:signIn", provider: "google" });
    }
  });
});
