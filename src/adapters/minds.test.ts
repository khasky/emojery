// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import mindsAdapter, { extractMindsPostRef, mindsTargetFromRef } from "./minds";
import { expectMatchesRegistryHosts } from "./test-fixtures";

describe("minds adapter", () => {
  it("matches its registry hosts only", () => {
    expectMatchesRegistryHosts(mindsAdapter, "minds");
    expect(mindsAdapter.matches("minds.com")).toBe(false);
    expect(mindsAdapter.matches("www.minds.com.evil.example")).toBe(false);
  });
});

describe("extractMindsPostRef", () => {
  it("derives one id from every URL form of a post", () => {
    for (const href of ["https://www.minds.com/newsfeed/1980957025361727492", "https://www.minds.com/newsfeed/1980957025361727492/", "https://www.minds.com/newsfeed/1980957025361727492?referrer=x", "https://minds.com/newsfeed/1980957025361727492"]) {
      const ref = extractMindsPostRef(href);
      expect(ref, href).not.toBeNull();
      expect(mindsTargetFromRef(ref!).targetId, href).toBe("1980957025361727492");
    }
  });

  it("reads nothing off a profile, a subpage or another host", () => {
    for (const href of ["https://www.minds.com/newsfeed/subscriptions", "https://www.minds.com/khasky/", "https://evil.example/newsfeed/1980957025361727492"]) expect(extractMindsPostRef(href), href).toBeNull();
    expect(extractMindsPostRef(null)).toBeNull();
  });

  it("builds a canonical URL that re-derives its own id", () => {
    const target = mindsTargetFromRef(extractMindsPostRef("https://www.minds.com/newsfeed/1980957025361727492")!);
    expect(target).toEqual({ site: "minds", targetId: "1980957025361727492", url: "https://www.minds.com/newsfeed/1980957025361727492" });
    expect(mindsTargetFromRef(extractMindsPostRef(target.url)!)).toEqual(target);
  });
});
