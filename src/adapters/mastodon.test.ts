// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import mastodonAdapter, { extractMastodonStatusRef, mastodonTargetFromRef } from "./mastodon";
import { expectMatchesRegistryHosts } from "./test-fixtures";

describe("mastodon adapter", () => {
  it("matches its registry hosts only", () => {
    expectMatchesRegistryHosts(mastodonAdapter, "mastodon");
    expect(mastodonAdapter.matches("mastodon.online")).toBe(false);
    expect(mastodonAdapter.matches("mastodon.social.evil.example")).toBe(false);
  });
});

describe("extractMastodonStatusRef", () => {
  it("derives one id from every URL form of a post", () => {
    for (const href of [
      "https://mastodon.social/@Mastodon/117762358651459689",
      "https://mastodon.social/@Mastodon/117762358651459689/",
      "https://mastodon.social/deck/@Mastodon/117762358651459689",
      "https://mastodon.social/@user@example.org/117762358651459689",
      "https://mastodon.social/users/Mastodon/statuses/117762358651459689",
      "https://mastodon.social/statuses/117762358651459689",
    ]) {
      const ref = extractMastodonStatusRef(href);
      expect(ref, href).not.toBeNull();
      expect(mastodonTargetFromRef(ref!).targetId, href).toBe("117762358651459689");
    }
  });

  it("reads nothing off a profile, a subpage or another host", () => {
    for (const href of ["https://mastodon.social/@Mastodon", "https://mastodon.social/@Mastodon/117762358651459689/reblogs", "https://mastodon.online/@Mastodon/117762358651459689"]) expect(extractMastodonStatusRef(href), href).toBeNull();
    expect(extractMastodonStatusRef(null)).toBeNull();
  });

  it("builds a canonical URL that re-derives its own id", () => {
    const target = mastodonTargetFromRef(extractMastodonStatusRef("https://mastodon.social/@Mastodon/117762358651459689")!);
    expect(target).toEqual({ site: "mastodon", targetId: "117762358651459689", url: "https://mastodon.social/@Mastodon/117762358651459689" });
    expect(mastodonTargetFromRef(extractMastodonStatusRef(target.url)!)).toEqual(target);
  });

  it("links a status by its id when the page gives no account", () => {
    expect(mastodonTargetFromRef({ statusId: "117762358651459689" }).url).toBe("https://mastodon.social/statuses/117762358651459689");
  });
});
