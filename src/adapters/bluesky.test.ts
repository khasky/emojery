// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import blueskyAdapter, { blueskyTargetFromRef, extractBlueskyPostRef } from "./bluesky";
import { expectMatchesRegistryHosts } from "./test-fixtures";

describe("bluesky adapter", () => {
  it("matches its registry hosts only", () => {
    expectMatchesRegistryHosts(blueskyAdapter, "bluesky");
    expect(blueskyAdapter.matches("m.bsky.app")).toBe(false);
    expect(blueskyAdapter.matches("bsky.app.evil.example")).toBe(false);
  });
});

describe("extractBlueskyPostRef", () => {
  it("derives one id from every URL form of a post", () => {
    for (const href of ["https://bsky.app/profile/bsky.app/post/3l6oveex3ii2l", "https://bsky.app/profile/bsky.app/post/3l6oveex3ii2l/", "https://bsky.app/profile/Bsky.App/post/3l6oveex3ii2l?ref=x"]) {
      const ref = extractBlueskyPostRef(href);
      expect(ref, href).not.toBeNull();
      expect(blueskyTargetFromRef(ref!).targetId, href).toBe("bsky.app/3l6oveex3ii2l");
    }
  });

  it("reads nothing off a profile, a subpage or another host", () => {
    for (const href of ["https://bsky.app/profile/bsky.app", "https://bsky.app/profile/did:plc:z72i7hdynmk6r22z27h6tvur/post/3l6oveex3ii2l", "https://bsky.app/profile/bsky.app/post/3l6oveex3ii2l/liked-by", "https://evil.example/profile/bsky.app/post/3l6oveex3ii2l"]) expect(extractBlueskyPostRef(href), href).toBeNull();
    expect(extractBlueskyPostRef(null)).toBeNull();
  });

  it("builds a canonical URL that re-derives its own id", () => {
    const target = blueskyTargetFromRef(extractBlueskyPostRef("https://bsky.app/profile/bsky.app/post/3l6oveex3ii2l")!);
    expect(target).toEqual({ site: "bluesky", targetId: "bsky.app/3l6oveex3ii2l", url: "https://bsky.app/profile/bsky.app/post/3l6oveex3ii2l" });
    expect(blueskyTargetFromRef(extractBlueskyPostRef(target.url)!)).toEqual(target);
  });

  it("lowercases the handle and refuses a did: in its place", () => {
    expect(extractBlueskyPostRef("https://bsky.app/profile/Khasky.BSKY.social/post/3l6oveex3ii2l")).toEqual({ handle: "khasky.bsky.social", postKey: "3l6oveex3ii2l" });
    expect(extractBlueskyPostRef("https://bsky.app/profile/did:plc:z72i7hdynmk6r22z27h6tvur/post/3l6oveex3ii2l")).toBeNull();
  });

  it("keeps two accounts' posts with one key apart", () => {
    const key = (handle: string) => blueskyTargetFromRef({ handle, postKey: "3l6oveex3ii2l" }).targetId;
    expect(key("bsky.app")).not.toBe(key("khasky.bsky.social"));
  });
});
