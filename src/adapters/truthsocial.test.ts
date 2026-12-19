// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { expectMatchesRegistryHosts } from "./test-fixtures";
import truthsocialAdapter, { extractTruthSocialPostRef, likePressedFromClasses, truthsocialTargetFromRef } from "./truthsocial";

describe("truthsocial adapter", () => {
  it("matches its registry hosts only", () => {
    expectMatchesRegistryHosts(truthsocialAdapter, "truthsocial");
    expect(truthsocialAdapter.matches("www.truthsocial.com")).toBe(false);
    expect(truthsocialAdapter.matches("truthsocial.com.evil.example")).toBe(false);
  });
});

describe("extractTruthSocialPostRef", () => {
  it("derives one id from every URL form of a post", () => {
    for (const href of [
      "https://truthsocial.com/@realDonaldTrump/posts/117808651866525796",
      "https://truthsocial.com/@realDonaldTrump/117808651866525796",
      "https://truthsocial.com/@i/posts/117808651866525796",
      "https://truthsocial.com/group/photographs/posts/117808651866525796",
      "https://truthsocial.com/@realDonaldTrump/posts/117808651866525796/?x=1",
    ]) {
      const ref = extractTruthSocialPostRef(href);
      expect(ref, href).not.toBeNull();
      expect(truthsocialTargetFromRef(ref!).targetId, href).toBe("117808651866525796");
    }
  });

  it("reads nothing off a profile, a subpage or another host", () => {
    for (const href of ["https://truthsocial.com/@realDonaldTrump", "https://truthsocial.com/@realDonaldTrump/posts/117808651866525796/retruths", "https://evil.example/@realDonaldTrump/posts/117808651866525796"]) expect(extractTruthSocialPostRef(href), href).toBeNull();
    expect(extractTruthSocialPostRef(null)).toBeNull();
  });

  it("builds a canonical URL that re-derives its own id", () => {
    const target = truthsocialTargetFromRef(extractTruthSocialPostRef("https://truthsocial.com/@realDonaldTrump/posts/117808651866525796")!);
    expect(target).toEqual({ site: "truthsocial", targetId: "117808651866525796", url: "https://truthsocial.com/@realDonaldTrump/posts/117808651866525796" });
    expect(truthsocialTargetFromRef(extractTruthSocialPostRef(target.url)!)).toEqual(target);
  });

  it("links a post by its id when the page gives no author", () => {
    expect(truthsocialTargetFromRef({ postId: "117808651866525796" }).url).toBe("https://truthsocial.com/@i/posts/117808651866525796");
  });
});

describe("likePressedFromClasses", () => {
  it("tells a pressed Like from one that only lights up on hover", () => {
    expect(likePressedFromClasses("flex w-full text-secondary-500")).toBe(true);
    expect(likePressedFromClasses("flex w-full hover:text-secondary-500")).toBe(false);
  });

  it("gives no answer once the classes are gone", () => {
    expect(likePressedFromClasses("flex w-full")).toBeNull();
  });
});
