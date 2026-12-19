// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { expectMatchesRegistryHosts } from "./test-fixtures";
import tumblrAdapter, { extractTumblrPostRef, likePressedFromIcon, tumblrTargetFromRef } from "./tumblr";

describe("tumblr adapter", () => {
  it("matches its registry hosts only", () => {
    expectMatchesRegistryHosts(tumblrAdapter, "tumblr");
    expect(tumblrAdapter.matches("staff.tumblr.com")).toBe(false);
    expect(tumblrAdapter.matches("www.tumblr.com.evil.example")).toBe(false);
  });
});

describe("extractTumblrPostRef", () => {
  it("derives one id from every URL form of a post", () => {
    for (const href of ["https://www.tumblr.com/staff/828009069026721792", "https://www.tumblr.com/staff/828009069026721792/premium-just-got-better", "https://www.tumblr.com/Staff/828009069026721792/?source=share", "https://tumblr.com/staff/828009069026721792"]) {
      const ref = extractTumblrPostRef(href);
      expect(ref, href).not.toBeNull();
      expect(tumblrTargetFromRef(ref!).targetId, href).toBe("828009069026721792");
    }
  });

  it("reads nothing off a profile, a subpage or another host", () => {
    for (const href of ["https://www.tumblr.com/staff", "https://www.tumblr.com/tagged/2026", "https://staff.tumblr.com/post/828009069026721792"]) expect(extractTumblrPostRef(href), href).toBeNull();
    expect(extractTumblrPostRef(null)).toBeNull();
  });

  it("builds a canonical URL that re-derives its own id", () => {
    const target = tumblrTargetFromRef(extractTumblrPostRef("https://www.tumblr.com/staff/828009069026721792")!);
    expect(target).toEqual({ site: "tumblr", targetId: "828009069026721792", url: "https://www.tumblr.com/staff/828009069026721792" });
    expect(tumblrTargetFromRef(extractTumblrPostRef(target.url)!)).toEqual(target);
  });

  it("does not read the site's own sections as blogs", () => {
    for (const section of ["tagged", "search", "post", "Explore"]) expect(extractTumblrPostRef(`https://www.tumblr.com/${section}/828009069026721792`)).toBeNull();
  });
});

describe("likePressedFromIcon", () => {
  it("reads the filled and the outlined heart at any size", () => {
    expect(likePressedFromIcon("#managed-icon__ds-like-filled-24")).toBe(true);
    expect(likePressedFromIcon("#managed-icon__ds-like-outline-20")).toBe(false);
  });

  it("gives no answer for another icon or none", () => {
    expect(likePressedFromIcon("#managed-icon__heart")).toBeNull();
    expect(likePressedFromIcon(null)).toBeNull();
  });
});
