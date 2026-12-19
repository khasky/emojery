// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { expectMatchesRegistryHosts } from "./test-fixtures";
import wonderfulAdapter, { extractWonderfulPostRef, wonderfulTargetFromRef } from "./wonderful";

describe("wonderful adapter", () => {
  it("matches its registry hosts only", () => {
    expectMatchesRegistryHosts(wonderfulAdapter, "wonderful");
    expect(wonderfulAdapter.matches("www.wonderful.dev")).toBe(false);
    expect(wonderfulAdapter.matches("wonderful.dev.evil.example")).toBe(false);
  });
});

describe("extractWonderfulPostRef", () => {
  it("derives one id from every URL form of a post", () => {
    for (const href of ["https://wonderful.dev/khasky/post/thread_qvh4l82zbt0c2se5u44qphc6", "https://wonderful.dev/khasky/post/thread_qvh4l82zbt0c2se5u44qphc6/", "https://wonderful.dev/khasky/post/thread_qvh4l82zbt0c2se5u44qphc6?x=1"]) {
      const ref = extractWonderfulPostRef(href);
      expect(ref, href).not.toBeNull();
      expect(wonderfulTargetFromRef(ref!).targetId, href).toBe("thread_qvh4l82zbt0c2se5u44qphc6");
    }
  });

  it("reads nothing off a profile, a subpage or another host", () => {
    for (const href of ["https://wonderful.dev/khasky", "https://wonderful.dev/khasky/post/thread_short", "https://evil.example/khasky/post/thread_qvh4l82zbt0c2se5u44qphc6"]) expect(extractWonderfulPostRef(href), href).toBeNull();
    expect(extractWonderfulPostRef(null)).toBeNull();
  });

  it("builds a canonical URL that re-derives its own id", () => {
    const target = wonderfulTargetFromRef(extractWonderfulPostRef("https://wonderful.dev/khasky/post/thread_qvh4l82zbt0c2se5u44qphc6")!);
    expect(target).toEqual({ site: "wonderful", targetId: "thread_qvh4l82zbt0c2se5u44qphc6", url: "https://wonderful.dev/khasky/post/thread_qvh4l82zbt0c2se5u44qphc6" });
    expect(wonderfulTargetFromRef(extractWonderfulPostRef(target.url)!)).toEqual(target);
  });
});
