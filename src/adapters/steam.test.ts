// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import steamAdapter, { extractSteamAppRef, steamTargetFromRef } from "./steam";
import { expectMatchesRegistryHosts } from "./test-fixtures";

describe("steam adapter", () => {
  it("matches its registry hosts only", () => {
    expectMatchesRegistryHosts(steamAdapter, "steam");
    expect(steamAdapter.matches("steamcommunity.com")).toBe(false);
    expect(steamAdapter.matches("store.steampowered.com.evil.example")).toBe(false);
  });
});

describe("extractSteamAppRef", () => {
  it("reads the app id whatever name, query or age gate the link carried", () => {
    for (const href of ["https://store.steampowered.com/app/578080/PUBG_BATTLEGROUNDS/", "https://store.steampowered.com/app/578080", "https://store.steampowered.com/app/578080/", "https://store.steampowered.com/app/578080/another_name/?l=german", "https://store.steampowered.com/agecheck/app/578080/"]) {
      expect(extractSteamAppRef(href)).toEqual({ appId: "578080" });
    }
  });

  it("reads nothing off a package, a bundle, a list, a subpage or another host", () => {
    for (const href of [
      "https://store.steampowered.com/sub/54029/",
      "https://store.steampowered.com/bundle/232/",
      "https://store.steampowered.com/search/?term=pubg",
      "https://store.steampowered.com/app/0/",
      "https://store.steampowered.com/app/578080/PUBG_BATTLEGROUNDS/extra",
      "https://steamcommunity.com/app/578080",
      null,
    ]) {
      expect(extractSteamAppRef(href)).toBeNull();
    }
  });
});

describe("steamTargetFromRef", () => {
  it("builds a canonical URL that re-derives its own id", () => {
    const target = steamTargetFromRef({ appId: "578080" });
    expect(target).toEqual({ site: "steam", targetId: "578080", url: "https://store.steampowered.com/app/578080/" });
    expect(extractSteamAppRef(target.url)).toEqual({ appId: "578080" });
  });
});
