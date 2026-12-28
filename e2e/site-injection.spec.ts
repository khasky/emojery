// SPDX-License-Identifier: GPL-3.0-or-later

import { type BrowserContext, type ElementHandle, expect, type Page, test } from "@playwright/test";
import { IG_PUBLIC_ACTION_ICON_PATH_PREFIXES } from "../src/adapters/instagram";
import {
  authConfigured,
  closeSession,
  ensureSignedOut,
  envUrl,
  extensionPageUrl,
  FIREFOX_NO_EXTENSION_PAGES,
  FIREFOX_NO_SIGN_IN,
  historyEntryCount,
  isFirefoxRun,
  localeMessage,
  openPopup,
  queuedVoteCount,
  REACTIONS,
  removeProfileUnlessKept,
  resolveExtensionId,
  searchTermFor,
  signInSkipReason,
  waitForEnrolledKey,
} from "./lib/extension";
import { expectLocalizedNativePlacement, type I18nLocaleCase, type LocalizedAdapterCheck } from "./lib/localized-placement";
import { debugEvidence, handleKnownInterstitials, hasLoginWallText, isNoActionSurface, safeGoto, safeReload, settleFullLoad, settlePage, waitForDisabledSiteEvidence, waitForMountEvidence } from "./lib/page-settle";
import {
  clickFirstUnselectedReactionOption,
  emojiGridOptionTexts,
  expectFocusedElementHasVisibleFocusRing,
  expectFocusedEmojeryTrigger,
  expectFocusedEmojiGridOption,
  expectVisibleEmojiGridOption,
  expectVisibleSearchFocused,
  fillVisibleEmojiSearch,
  findMatchingEmojeryTrigger,
  firstMatchingEvidenceTargetKey,
  pickReactionOnMatchingHost,
  pollForValue,
  visibleReactionOptionCount,
  waitForMountedTargetKey,
  waitForVisibleEmojeryTrigger,
} from "./lib/picker-probes";
import {
  type AuthTabHandle,
  authPageFromUserAction,
  expectHistoryRowCount,
  expectHistorySearchFiltersReaction,
  expectHistorySignedOut,
  expectLatestHistoryReactions,
  openLatestHistoryReactionPage,
  setReplaceNativeFromPopup,
  setSiteEnabledFromPopup,
  signInTestAccount,
  waitForReactionOnHistoryPage,
} from "./lib/popup-probes";
import { DEEP_QUERY_ALL_SRC } from "./lib/probe-src";
import { clearReactionOnTarget, clickReactionBySearchOnTarget, expectPickerClosed, expectReactionOptionSelected, expectSelectedReaction, expectVisibleReactionOptions, pickReactionBySearchOnTarget } from "./lib/reaction-actions";
import { AGREE_TERMS_CHECKBOX_SELECTOR, GATE_SIGNIN_CLASS, HIDDEN_SELECTOR } from "./lib/selectors";
import type { MountEvidence, SupportedSiteScenario } from "./lib/site-evidence";
import { keyMatchDiagnostic, launchE2eBrowserSession, settleAndRequireMount, skipWithShot } from "./lib/site-session";
import { isBlockUrl } from "./lib/site-walls";
import { SUPPORTED_SITE_SCENARIOS } from "./supported-sites";

interface SiteCheckOptions {
  replaceNative?: boolean;
  /** After the replace-on checks pass, toggle the setting back OFF via the
   *  popup and assert every hidden native control on the LIVE page is restored
   *  in place (no reload). Regression: Reddit keeps its vote block inside
   *  shreddit-post's shadow DOM, where a non-piercing restore sweep never found
   *  the hidden marker - natives stayed hidden until a full page reload. */
  verifyRestoreAfterReplaceOff?: boolean;
  verifyAuthedReactionHistory?: boolean;
  verifyPerSiteToggle?: boolean;
  verifyUnauthAuthClick?: boolean;
  colorScheme?: "light" | "dark";
}

const supportedSiteScenarios: SupportedSiteScenario[] = SUPPORTED_SITE_SCENARIOS.map((scenario) => ({ ...scenario, url: envUrl(scenario.urlKey) }));

let context: BrowserContext;
let generatedUserDataDir: string | null = null;

test.beforeAll(async () => {
  const session = await launchE2eBrowserSession();
  context = session.context;
  generatedUserDataDir = session.generatedUserDataDir;
});

test.afterAll(async () => {
  const keepOpenMs = Number(process.env.E2E_KEEP_OPEN_MS ?? 0);
  if (keepOpenMs > 0) {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, keepOpenMs));
  }
  await context?.close();
  if (generatedUserDataDir) await removeProfileUnlessKept(generatedUserDataDir);
});

test("extension is loaded in the browser profile", async () => {
  // The load proof here is opening auth.html; on firefox the placement tests
  // themselves are the load proof (a mount = the temporary add-on is running).
  test.skip(isFirefoxRun(), FIREFOX_NO_EXTENSION_PAGES);
  const extensionId = await resolveExtensionId(context);
  expect(extensionId, "Emojery must be loaded as an unpacked extension before site checks run").not.toBeNull();
  if (!extensionId) return;

  const auth = await context.newPage();
  try {
    await auth.goto(extensionPageUrl(extensionId, "auth.html"));
    await expect(auth.locator(AGREE_TERMS_CHECKBOX_SELECTOR)).toBeVisible();
  } finally {
    await auth.close().catch(() => {});
  }
});

test("private window: supported site button opens auth.html", async () => {
  test.skip(isFirefoxRun(), FIREFOX_NO_EXTENSION_PAGES);
  const session = await launchE2eBrowserSession({
    incognito: true,
    useGeneratedUserDataDir: true,
  });
  const site = pickerBehaviorScenario();
  const page = await session.context.newPage();
  let authPage: AuthTabHandle | null = null;
  try {
    const evidence = await openSupportedSitePage(page, site);
    authPage = await verifyUnauthClickOpensAuthTab(session.context, page, site, evidence);
    expect(authPage, "A private-window supported-site click should open visible auth.html").not.toBeNull();
    if (!authPage) return;
    // Chromium-only above, so the handle is the Playwright page.
    await expect((authPage as Page).locator(AGREE_TERMS_CHECKBOX_SELECTOR)).toBeVisible();
  } finally {
    await authPage?.close().catch(() => {});
    await page.close().catch(() => {});
    await closeSession(session);
  }
});

test.describe("shared picker behavior", () => {
  test("github: supports toggle-off, switch reaction, and cross-tab sync", async () => {
    test.skip(isFirefoxRun(), FIREFOX_NO_SIGN_IN);
    test.skip(!authConfigured(), signInSkipReason("authed picker behavior e2e checks"));

    const session = await launchE2eBrowserSession();
    const site = pickerBehaviorScenario();
    const pageOne = await session.context.newPage();
    const pageTwo = await session.context.newPage();
    try {
      await ensureSignedOut(session.context);
      await expectHistorySignedOut(session.context);
      const evidence = await signInOnSupportedSite(session.context, pageOne, site);
      // History is device-local, so a throwaway profile starts with none, and
      // signing in through the gate casts exactly the one reaction it was holding -
      // anything but a single row means something earlier in this run wrote one.
      if (session.generatedUserDataDir) {
        await waitForEnrolledKey(session.context);
        await expectHistoryRowCount(session.context, 1);
      }
      const targetKey = firstMatchingEvidenceTargetKey(site, evidence);
      expect(targetKey, debugEvidence(evidence)).not.toBeNull();
      if (!targetKey) return;

      await clearReactionOnTarget(pageOne, site, targetKey);
      await expectReactionOptionSelected(pageOne, site, targetKey, REACTIONS.heart, false);

      const firstPick = await clickReactionBySearchOnTarget(pageOne, site, targetKey, REACTIONS.heart, searchTermFor(REACTIONS.heart));
      await expectSelectedReaction(pageOne, site, targetKey, REACTIONS.heart);
      await expectLatestHistoryReactions(session.context, [REACTIONS.heart]);

      await clickReactionBySearchOnTarget(pageOne, site, targetKey, REACTIONS.heart, searchTermFor(REACTIONS.heart));
      await expectReactionOptionSelected(pageOne, site, targetKey, REACTIONS.heart, false);
      await expectSelectedReaction(pageOne, site, targetKey, null);
      await expectLatestHistoryReactions(session.context, [REACTIONS.heart]);

      const { page: removedHistoryPage, shouldClose: shouldCloseRemovedHistory } = await openLatestHistoryReactionPage(session.context, firstPick);
      try {
        await expectSelectedReaction(removedHistoryPage, site, targetKey, null);
      } finally {
        if (shouldCloseRemovedHistory) {
          await removedHistoryPage.close().catch(() => {});
        }
      }

      await pickReactionBySearchOnTarget(pageOne, site, targetKey, REACTIONS.heart, searchTermFor(REACTIONS.heart));
      await expectSelectedReaction(pageOne, site, targetKey, REACTIONS.heart);
      await pickReactionBySearchOnTarget(pageOne, site, targetKey, REACTIONS.fire, searchTermFor(REACTIONS.fire));
      await expectSelectedReaction(pageOne, site, targetKey, REACTIONS.fire);
      await expectLatestHistoryReactions(session.context, [REACTIONS.fire, REACTIONS.heart]);
      await expectHistorySearchFiltersReaction(session.context, REACTIONS.fire);

      await openSupportedSitePage(pageTwo, site);
      await waitForMountedTargetKey(pageTwo, targetKey, site);
      await expectSelectedReaction(pageTwo, site, targetKey, REACTIONS.fire);

      await pickReactionBySearchOnTarget(pageOne, site, targetKey, REACTIONS.heart, searchTermFor(REACTIONS.heart));
      await expectSelectedReaction(pageOne, site, targetKey, REACTIONS.heart);
      await expectSelectedReaction(pageTwo, site, targetKey, REACTIONS.heart);

      await pickReactionBySearchOnTarget(pageOne, site, targetKey, REACTIONS.fire, searchTermFor(REACTIONS.fire));
      await expectSelectedReaction(pageOne, site, targetKey, REACTIONS.fire);
      await expectSelectedReaction(pageTwo, site, targetKey, REACTIONS.fire);
    } finally {
      await ensureSignedOut(session.context).catch(() => {});
      await pageTwo.close().catch(() => {});
      await pageOne.close().catch(() => {});
      await closeSession(session);
    }
  });

  test("github: picker supports keyboard operation with reduced motion", async () => {
    test.skip(isFirefoxRun(), FIREFOX_NO_SIGN_IN);
    test.skip(!authConfigured(), signInSkipReason("authed keyboard e2e checks"));

    const session = await launchE2eBrowserSession();
    const site = pickerBehaviorScenario();
    const page = await session.context.newPage();
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      // A pick sticks only signed-in; start from a cleared target so the
      // keyboard picks assert deterministically across re-runs.
      await ensureSignedOut(session.context);
      const evidence = await signInOnSupportedSite(session.context, page, site);
      const targetKey = firstMatchingEvidenceTargetKey(site, evidence);
      expect(targetKey, debugEvidence(evidence)).not.toBeNull();
      if (!targetKey) return;
      await clearReactionOnTarget(page, site, targetKey);

      const trigger = await waitForVisibleEmojeryTrigger(page, site, targetKey);
      expect(trigger, debugEvidence(evidence)).not.toBeNull();
      if (!trigger) return;
      try {
        await trigger.focus();
        await page.keyboard.press(" ");
        await expectVisibleReactionOptions(page);
        await expectVisibleSearchFocused(page);

        await page.keyboard.press("Escape");
        await expectPickerClosed(page);
        await expectFocusedEmojeryTrigger(page, targetKey);

        await trigger.focus();
        await page.keyboard.press("Enter");
        await expectVisibleReactionOptions(page);
        await expectVisibleSearchFocused(page);

        await page.keyboard.press("Escape");
        await expectPickerClosed(page);
        await expectFocusedEmojeryTrigger(page, targetKey);

        await trigger.focus();
        await page.keyboard.press("Enter");
        await expectVisibleReactionOptions(page);
        // Bottom-right dead zone of whatever viewport this session got, so an
        // outside-click dismissal isn't pinned to the 1366x900 launch size.
        const viewport = page.viewportSize() ?? { width: 1366, height: 900 };
        await page.mouse.click(viewport.width - 36, viewport.height - 30);
        await expectPickerClosed(page);

        await trigger.scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => {});
        await trigger.focus();
        await page.keyboard.press("Enter");
        await expectVisibleReactionOptions(page);
        await page.mouse.wheel(0, 500);
        await expectPickerClosed(page);

        await trigger.focus();
        await page.keyboard.press("ArrowDown");
        await expectVisibleReactionOptions(page);
        const gridOptions = await emojiGridOptionTexts(page);
        expect(gridOptions.length, "Picker should expose multiple emoji choices").toBeGreaterThanOrEqual(2);
        await page.keyboard.press("ArrowDown");
        await expectFocusedEmojiGridOption(page, gridOptions[0]!);
        await expectFocusedElementHasVisibleFocusRing(page);
        await page.keyboard.press("ArrowRight");
        await expectFocusedEmojiGridOption(page, gridOptions[1]!);
        await page.keyboard.press("ArrowLeft");
        await expectFocusedEmojiGridOption(page, gridOptions[0]!);
        await page.keyboard.press("End");
        await expectFocusedEmojiGridOption(page, gridOptions[gridOptions.length - 1]!);
        await page.keyboard.press("Home");
        await expectFocusedEmojiGridOption(page, gridOptions[0]!);
        const keyboardPickedReaction = gridOptions[0] === REACTIONS.heart ? gridOptions[1]! : gridOptions[0]!;
        if (keyboardPickedReaction !== gridOptions[0]) {
          await page.keyboard.press("ArrowRight");
          await expectFocusedEmojiGridOption(page, keyboardPickedReaction);
        }
        await page.keyboard.press(" ");
        await expectSelectedReaction(page, site, targetKey, keyboardPickedReaction);

        const reactedTrigger = await waitForVisibleEmojeryTrigger(page, site, targetKey);
        expect(reactedTrigger, "Selected reaction should keep a visible trigger").not.toBeNull();
        if (!reactedTrigger) return;
        try {
          await reactedTrigger.focus();
        } finally {
          await reactedTrigger.dispose().catch(() => {});
        }
        await page.keyboard.press("ArrowDown");
        await expectVisibleReactionOptions(page);
        await fillVisibleEmojiSearch(page, "red heart");
        await expectVisibleEmojiGridOption(page, REACTIONS.heart);
        await page.keyboard.press("Tab");
        await expectFocusedEmojiGridOption(page, REACTIONS.heart);
        await page.keyboard.press("Enter");
        await expectSelectedReaction(page, site, targetKey, REACTIONS.heart);
        await expectFocusedEmojeryTrigger(page, targetKey);
      } finally {
        await trigger.dispose().catch(() => {});
      }
    } finally {
      await ensureSignedOut(session.context).catch(() => {});
      await page.close().catch(() => {});
      await closeSession(session);
    }
  });
});

const i18nLocaleCases: I18nLocaleCase[] = [
  { locale: "ru", query: "\u043B\u044E\u0431\u043E\u0432\u044C" },
  { locale: "de", query: "Liebe" },
  { locale: "ja", query: "\u611B" },
];

const localizedAdapterChecks: LocalizedAdapterCheck[] = [
  {
    site: "x",
    label: "X status detail",
    labelPatterns: {
      ru: ["\u043D\u0440\u0430\u0432"],
      de: ["gef\u00E4llt", "mag ich"],
      ja: ["\u3044\u3044\u306D"],
    },
  },
  {
    site: "threads",
    label: "Threads post detail",
    labelPatterns: {
      ru: ["\u043D\u0440\u0430\u0432"],
      de: ["gef\u00E4llt", "mag ich"],
      ja: ["\u3044\u3044\u306D"],
    },
    maxHorizontalDistance: 260,
  },
  {
    site: "youtube",
    label: "YouTube watch actions",
    labelPatterns: {
      ru: ["\u043D\u0440\u0430\u0432", "\u043F\u043E\u0434\u0435\u043B\u0438\u0442\u044C\u0441\u044F"],
      de: ["gef\u00E4llt", "mag ich", "teilen"],
      ja: ["\u9AD8\u304F\u8A55\u4FA1", "\u5171\u6709"],
    },
    maxHorizontalDistance: 520,
  },
  {
    site: "facebook",
    label: "Facebook post detail",
    labelPatterns: {
      ru: ["\u043D\u0440\u0430\u0432"],
      de: ["gef\u00E4llt"],
      ja: ["\u3044\u3044\u306D"],
    },
  },
  {
    site: "instagram",
    label: "Instagram public post",
    labelPatterns: {
      ru: ["\u043D\u0440\u0430\u0432"],
      de: ["gef\u00E4llt", "mag ich"],
      ja: ["\u3044\u3044\u306D"],
    },
    maxHorizontalDistance: 280,
  },
];

for (const localeCase of i18nLocaleCases) {
  test(`i18n: popup strings and emoji search work with --lang=${localeCase.locale}`, async () => {
    test.skip(isFirefoxRun(), FIREFOX_NO_EXTENSION_PAGES);
    test.setTimeout(Number(process.env.E2E_I18N_TEST_TIMEOUT_MS ?? 420_000));

    const session = await launchE2eBrowserSession({ locale: localeCase.locale });
    const site = pickerBehaviorScenario();
    const popup = await openPopup(session.context);
    const page = await session.context.newPage();
    try {
      await expect(
        popup.getByRole("tab", {
          name: localeMessage(localeCase.locale, "tabSettings"),
        }),
      ).toBeVisible();
      await expect(
        popup.getByRole("tab", {
          name: localeMessage(localeCase.locale, "tabHistory"),
        }),
      ).toBeVisible();
      await expect(
        popup.getByRole("tab", {
          name: localeMessage(localeCase.locale, "tabAccount"),
        }),
      ).toBeVisible();
      await expect(
        popup
          .getByText(localeMessage(localeCase.locale, "settingEnabled"), {
            exact: true,
          })
          .first(),
      ).toBeVisible();

      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const adapterCheck of localizedAdapterChecks) {
        const localizedSite = localizedAdapterScenario(adapterCheck);
        const localizedEvidence = await openSupportedSitePage(page, localizedSite);
        await expectLocalizedNativePlacement(page, localizedSite, adapterCheck, localeCase.locale, localizedEvidence);
      }

      // The localized emoji search + pick needs a real signed-in reaction, so it
      // runs only when the test credentials are configured - the always-on
      // popup-string and localized-placement checks above stay unauthenticated.
      if (authConfigured()) {
        await ensureSignedOut(session.context, localeCase.locale);
        const evidence = await signInOnSupportedSite(session.context, page, site, localeCase.locale);
        const targetKey = firstMatchingEvidenceTargetKey(site, evidence);
        expect(targetKey, debugEvidence(evidence)).not.toBeNull();
        if (targetKey) {
          await clearReactionOnTarget(page, site, targetKey);
          await pickReactionBySearchOnTarget(page, site, targetKey, REACTIONS.heart, localeCase.query);
          await expectSelectedReaction(page, site, targetKey, REACTIONS.heart);
        }
      }
    } finally {
      await ensureSignedOut(session.context, localeCase.locale).catch(() => {});
      await page.close().catch(() => {});
      await popup.close().catch(() => {});
      await closeSession(session);
    }
  });
}

// Instagram's action icons carry every shipped UI locale - the EN/RU/UA stems
// behind them cover 3 of the 26, so a glyph redesign would strand the rest with
// no failing test anywhere. Pin the shipped prefixes against the live post.
test("instagram: shipped action-icon paths still match the live post", async () => {
  const site = supportedSiteScenarios.find((scenario) => scenario.urlKey === "INSTAGRAM_POST");
  expect(site, "the INSTAGRAM_POST scenario must stay in supported-sites.ts").toBeDefined();
  if (!site) return;

  const page = await context.newPage();
  try {
    const navOk = await safeGoto(page, site.url);
    await settlePage(page, site);
    await skipWithShot(page, site, !navOk || isBlockUrl(page.url()), `Instagram served an anti-bot shell, no icons to read: ${page.url()}`, "instagram-icon-paths-wall");
    const missing = await page.evaluate((prefixes) => {
      const paths = Array.from(document.querySelectorAll("svg[aria-label] path[d]")).map((path) => (path.getAttribute("d") ?? "").replace(/\s+/g, " "));
      return prefixes.filter((prefix) => !paths.some((pathData) => pathData.startsWith(prefix)));
    }, IG_PUBLIC_ACTION_ICON_PATH_PREFIXES);
    expect(missing, "Instagram redesigned an action icon - refresh the prefixes in src/adapters/instagram.ts").toEqual([]);
  } finally {
    await page.close().catch(() => {});
  }
});

function youtubeScenario(urlKey: "YOUTUBE" | "YOUTUBE_SHORTS"): SupportedSiteScenario {
  const site = supportedSiteScenarios.find((scenario) => scenario.urlKey === urlKey);
  if (!site) throw new Error(`Missing the ${urlKey} scenario - supported-sites.ts changed`);
  return site;
}

// The guide's Shorts entry carries no href - it is a router command, so the hop is a
// click on the entry, and logged out a watch page renders no guide entries until the
// drawer is opened, hence the guide button first. "Shorts" is a product name YouTube
// leaves untranslated. Null once the router has landed on a Short, else why it could not.
async function hopToShortsFromGuide(page: Page): Promise<string | null> {
  // Forced, because the guide button sits under the player's own animations and never
  // reports stable. The synthetic one behind it is what Chromium's Polymer answers when
  // the forced click lands on an overlay instead; Gecko takes only the real one.
  await page
    .locator("#guide-button button")
    .first()
    .click({ force: true, timeout: 5_000 })
    .catch(() => {});
  await page.evaluate(() => {
    document.querySelector<HTMLElement>("#guide-button button, #guide-button")?.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }));
  });
  const entry = page.locator('ytd-guide-entry-renderer:has-text("Shorts"), ytd-mini-guide-entry-renderer:has-text("Shorts")').first();
  const entryReady = await entry.waitFor({ state: "attached", timeout: 15_000 }).then(
    () => true,
    () => false,
  );
  if (!entryReady) {
    const guide = await page.evaluate(() => ({ button: !!document.querySelector("#guide-button"), entries: document.querySelectorAll("ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer").length }));
    return `no Shorts entry in the guide (guide button ${guide.button ? "present" : "missing"}, ${guide.entries} entries rendered)`;
  }
  const clicked = await page.evaluate(() => {
    const entries = Array.from(document.querySelectorAll<HTMLElement>("ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer"));
    const target = entries.find((candidate) => (candidate.textContent ?? "").trim().startsWith("Shorts"))?.querySelector<HTMLElement>("a, tp-yt-paper-item");
    if (!target) return false;
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }));
    return true;
  });
  if (!clicked) return "the guide's Shorts entry went away before the click";
  return await page.waitForURL(/\/shorts\//, { timeout: 30_000 }).then(
    () => null,
    () => `the router never landed on a Short (still ${page.url()})`,
  );
}

// An in-page hop to a Short leaves the WHOLE watch page mounted under
// `ytd-watch-flexy[hidden]`, `#top-level-buttons-computed` and its like/dislike included.
// That row still resolves a binding, so a candidate order that does not check whether a
// row is rendered prefers it over the Shorts rail and mounts the trigger inside a
// `display: none` subtree - the Short then shows no button at all (reported against
// 1.0.0, both engines). Every other YouTube case here opens its surface directly, where
// no watch page exists to be left behind, which is how the suite stayed green through it.
test("youtube: an in-page hop from the watch page to Shorts mounts on the Shorts rail", async () => {
  test.slow();
  const watch = youtubeScenario("YOUTUBE");
  const shorts = youtubeScenario("YOUTUBE_SHORTS");
  const page = await context.newPage();
  try {
    const navOk = await safeGoto(page, watch.url);
    await settleAndRequireMount(page, watch, { navOk, phase: "initial", skipLabelPrefix: "youtube-hop-" });

    await page.evaluate(() => {
      (window as Window & { __emojeryHopMarker?: string }).__emojeryHopMarker = "watch";
    });
    const hopFailure = await hopToShortsFromGuide(page);
    await skipWithShot(page, shorts, hopFailure !== null, `YouTube offered no in-page hop to Shorts from ${page.url()}: ${hopFailure}`, "youtube-hop-unavailable");

    // The surviving watch page IS the condition under test: a full load would clear it,
    // and what follows would then pass as an ordinary direct Shorts visit.
    const marker = await page.evaluate(() => (window as Window & { __emojeryHopMarker?: string }).__emojeryHopMarker ?? null);
    expect(marker, "the hop reloaded the page instead of routing in place, so the watch page YouTube leaves behind is gone and this case no longer covers it").toBe("watch");

    const railScenario: SupportedSiteScenario = { ...shorts, url: page.url(), requiredHostAncestorSelectors: ["reel-action-bar-view-model"] };
    const evidence = await settleAndRequireMount(page, railScenario, { navOk: true, phase: "initial", skipLabelPrefix: "youtube-hop-" });
    expect(evidence.missingRequiredHostAncestors, `the trigger is not in the Shorts rail after the hop - the hidden watch row won the candidate order (or YouTube renamed the rail element, which src/adapters/youtube.ts would name too). ${debugEvidence(evidence)}`).toHaveLength(0);
  } finally {
    await page.close().catch(() => {});
  }
});

// Always-on unauth coverage - the state a real default visitor gets: default
// settings (`replaceNative=false`), no platform login, no Emojery sign-in.
// Asserts the trigger mounts in the right place (no duplicate) AND that
// clicking the visible trigger opens auth.html.
for (const site of supportedSiteScenarios) {
  test(`${site.site}: ${site.label} default unauth placement and auth-click`, async () => {
    // One load, but a generous one: safeGoto navigates on the context's
    // E2E_NAV_TIMEOUT_MS (60s) and the mount evidence waits up to E2E_SITE_TIMEOUT_MS
    // (70s) after that - 130s, already past the 120s default before anything goes
    // wrong. A live site that answers slowly - or serves the blank shell
    // X gives a logged-out profile feed on CI - then burns the budget before
    // isNoActionSurface can turn it into the skip this suite has for exactly that,
    // and a walled page reports as a hard timeout instead. The authed sibling below
    // raises its own budget for the same reason.
    test.setTimeout(Number(process.env.E2E_UNAUTH_SITE_TIMEOUT_MS ?? 240_000));

    const isolatedSession = site.isolatedContext && !process.env.E2E_USER_DATA_DIR ? await launchE2eBrowserSession() : null;
    const activeContext = isolatedSession?.context ?? context;
    try {
      await verifySupportedSiteInjection(activeContext, site, { verifyUnauthAuthClick: true });
    } finally {
      if (isolatedSession) await closeSession(isolatedSession);
    }
  });
}

// Amazon answers some clients with 200, the real title, nav and footer, and a
// product container holding nothing but scripts. The live page is emptied in transit
// here because an ordinary client is served the product. A trigger on that shell
// reacts to a product nobody can see, and it also keeps isNoActionSurface from
// recognising the page as one with nothing to mount on.
test("amazon: a product page served without its product gets no trigger", async () => {
  const site = supportedSiteScenarios.find((scenario) => scenario.label === "Amazon CA product page");
  if (!site) throw new Error("Missing Amazon CA product page scenario");
  const page = await context.newPage();
  try {
    let emptied = 0;
    await page.route(site.url, async (route) => {
      const response = await route.fetch();
      const original = await response.text();
      const body = original.replace(/(<div id="dp-container"[^>]*>)[\s\S]*?(?=<div [^>]*id="navFooter")/, "$1<script></script></div></div>");
      if (body !== original) emptied += 1;
      const headers = { ...response.headers() };
      // The body served here is already decoded.
      delete headers["content-encoding"];
      delete headers["content-length"];
      await route.fulfill({ status: response.status(), headers, body });
    });
    const navOk = await safeGoto(page, site.url);
    await skipWithShot(page, site, !navOk || emptied === 0, "Amazon served no product page to empty (anti-bot / HTTP error)", "empty-product-not-served");
    await settleFullLoad(page);

    const evidence = await waitForMountEvidence(page, site);
    expect(evidence.nativeCount, `the product was not removed from the page. ${debugEvidence(evidence)}`).toBe(0);
    expect(evidence.hostCount, debugEvidence(evidence)).toBe(0);
    expect(isNoActionSurface(evidence), debugEvidence(evidence)).toBe(true);
  } finally {
    await page.close().catch(() => {});
  }
});

// Multi-language logged-out coverage for X. Signed out, X exposes NO data-testids; the
// adapter finds the action row and Like control by each action's stable,
// language-INDEPENDENT icon name, `svg[data-icon]` or a sprite's `<use href="#icon-heart">` (the
// `xLabels` registry in src/adapters/x.ts).
// Running the real feed in several languages keeps detection from regressing to an
// enumerated-language list (verified live on x.com/romero: ru/uk/de/ja/zh all mount on
// icon-heart). The CJK pair is the load-bearing half - unit coverage proves the stems miss
// there (action-labels.test.ts), so a mount here is the icon path's doing.
function xProfileFeedScenario(): SupportedSiteScenario {
  const site = supportedSiteScenarios.find((scenario) => scenario.site === "x" && scenario.label === "X profile feed");
  if (!site) throw new Error("Missing X profile feed scenario");
  return site;
}
for (const locale of ["ru-RU", "uk-UA", "de-DE", "ja-JP", "zh-CN"]) {
  test(`x: X profile feed mounts logged-out in ${locale} (language-independent icon)`, async () => {
    const session = await launchE2eBrowserSession({ locale });
    try {
      await verifySupportedSiteInjection(session.context, xProfileFeedScenario(), {});
    } finally {
      await closeSession(session);
    }
  });
}

// Theme coverage for X's logged-out (icon-based) mount. The action icons are
// theme-INDEPENDENT (the same icon name in light and dark, verified live), and
// logged-out X follows the system color scheme - so the picker must mount and
// place correctly in BOTH themes. Verified here in the site-injection harness
// (which reliably reveals X's action row, unlike the contrast harness).
for (const colorScheme of ["light", "dark"] as const) {
  test(`x: X profile feed mounts logged-out in ${colorScheme} theme`, async () => {
    const session = await launchE2eBrowserSession();
    try {
      await verifySupportedSiteInjection(session.context, xProfileFeedScenario(), {
        colorScheme,
      });
    } finally {
      await closeSession(session);
    }
  });
}

for (const site of supportedSiteScenarios) {
  test(`${site.site}: ${site.label} handles auth, reaction history, and per-site toggle`, async () => {
    test.skip(isFirefoxRun(), FIREFOX_NO_SIGN_IN);
    test.skip(!authConfigured(), signInSkipReason("authed site e2e checks"));
    // The authed flow chains sign-in (with its own retry) and up to three
    // mount-evidence waits - initial load, post-sign-in reload, history URL -
    // so a slow-but-working anti-bot shell overruns the 120s default: Reddit's
    // js_challenge, and worst of all Amazon, whose "Continue shopping"
    // interstitial fires on all three loads (~246s live). A walled page skips early.
    test.setTimeout(Number(process.env.E2E_AUTHED_SITE_TIMEOUT_MS ?? 420_000));

    const isolatedSession = site.isolatedContext && !process.env.E2E_USER_DATA_DIR ? await launchE2eBrowserSession() : null;
    try {
      await verifySupportedSiteInjection(isolatedSession?.context ?? context, site, {
        verifyAuthedReactionHistory: true,
        verifyPerSiteToggle: true,
        verifyUnauthAuthClick: true,
      });
    } finally {
      if (isolatedSession) await closeSession(isolatedSession);
    }
  });
}

// Coverage exception: a scenario with `expectHiddenNativeOnReplace: false`
// (Amazon CA) runs this case as a plain placement re-run - the hidden-native
// assert, the `replacedNativeInvisibleSelectors` check and the
// restore-after-off leg all sit behind `expectHiddenNative`. So a total
// replace-native regression on that scenario would not turn this test red;
// the Amazon US scenario is the one that pins replacement.
for (const site of supportedSiteScenarios) {
  test(`${site.site}: ${site.label} replaces native buttons after popup toggle`, async () => {
    const isolatedSession = process.env.E2E_USER_DATA_DIR ? null : await launchE2eBrowserSession();
    const activeContext = isolatedSession?.context ?? context;
    try {
      await setReplaceNativeFromPopup(activeContext, true);
      try {
        await verifySupportedSiteInjection(activeContext, site, { replaceNative: true, verifyRestoreAfterReplaceOff: true });
      } finally {
        // The in-test restore only runs on the expectHiddenNative path, so an
        // early test.skip - or a scenario with expectHiddenNativeOnReplace:false -
        // used to leave the setting ON. With E2E_USER_DATA_DIR the profile
        // outlives the run and would poison the next scenario.
        await setReplaceNativeFromPopup(activeContext, false).catch(() => {});
      }
    } finally {
      if (isolatedSession) await closeSession(isolatedSession);
    }
  });
}

async function verifySupportedSiteInjection(browserContext: BrowserContext, site: SupportedSiteScenario, options: SiteCheckOptions = {}): Promise<void> {
  const page = await browserContext.newPage();
  let authPage: AuthTabHandle | null = null;
  let signedIn = false;
  try {
    if (options.colorScheme) {
      await page.emulateMedia({ colorScheme: options.colorScheme });
    }
    if (options.verifyAuthedReactionHistory) {
      await ensureSignedOut(browserContext);
    }

    const navOk = await safeGoto(page, site.url);
    const expectHiddenNative = !!options.replaceNative && site.expectHiddenNativeOnReplace !== false;
    const evidence = await settleAndRequireMount(page, site, { navOk, phase: "initial", expectHiddenNative });
    if (site.maxHosts !== undefined) {
      expect(evidence.visibleHostCount, debugEvidence(evidence)).toBeLessThanOrEqual(site.maxHosts);
      expect(evidence.visibleMatchingHostCount, debugEvidence(evidence)).toBeLessThanOrEqual(site.maxHosts);
    }
    if (expectHiddenNative) {
      // replaceNative leg only: a login-walled/anti-bot shell has no real native to hide - skip
      // that leg, keep the mount asserts.
      await skipWithShot(page, site, (isBlockUrl(evidence.url) || hasLoginWallText(evidence)) && evidence.hiddenNativeCount === 0, `Native replacement not verifiable on ${site.site}'s anti-bot / login-wall shell (host mounted + placed, native login-gated): ${debugEvidence(evidence)}`, "replacenative-challenge-shell");
      expect(evidence.hiddenNativeCount, debugEvidence(evidence)).toBeGreaterThan(0);
      if (site.replacedNativeInvisibleSelectors?.length) {
        const visibleReplaced = await page.evaluate((selectors) => {
          return selectors
            .flatMap((sel) => Array.from(document.querySelectorAll<HTMLElement>(sel)))
            .filter((el) => {
              const rect = el.getBoundingClientRect();
              return rect.width > 0 && rect.height > 0 && getComputedStyle(el).display !== "none";
            }).length;
        }, site.replacedNativeInvisibleSelectors);
        expect(visibleReplaced, `replaced native control still visible under replaceNative: ${debugEvidence(evidence)}`).toBe(0);
      }
      if (options.verifyRestoreAfterReplaceOff) {
        await setReplaceNativeFromPopup(browserContext, false);
        // The settings watcher restores in place - poll the live page (shadow-
        // piercing) until no hidden marker remains, WITHOUT reloading.
        const restored = await page
          .waitForFunction(
            `(() => {
              ${DEEP_QUERY_ALL_SRC}
              return deepQueryAll('${HIDDEN_SELECTOR}').length === 0;
            })()`,
            undefined,
            { timeout: 15_000 },
          )
          .then(
            () => true,
            () => false,
          );
        expect(restored, `hidden native controls not restored after toggling replace-native OFF: ${debugEvidence(evidence)}`).toBe(true);
      }
    }
    expect(evidence.placementOk, debugEvidence(evidence)).toBe(true);
    expect(evidence.missingRequiredHostAncestors, debugEvidence(evidence)).toHaveLength(0);
    // Visual-correctness invariants beyond proximity. Two are asserted because both
    // read only our OWN host: one target key on more than one connected anchor is a
    // duplicate/stolen-host bug, and a host that renders visible but under 8px in
    // either axis is a trigger the user cannot hit - the shipped one is ~20px on every
    // surface, vertical icon rails included. The overlap ratio stays evidence-only: it
    // compares against `nativeSelectors`, which are too coarse to tell "beside" from
    // "inside" (YouTube legitimately reports full overlap), so asserting it false-fails.
    // The hidden-ancestor and stray-tooltip counts are collected and asserted nowhere.
    expect(evidence.duplicateMatchingKeys, `A target key must not appear on more than one connected anchor. ${debugEvidence(evidence)}`).toHaveLength(0);
    expect(evidence.clippedMatchingCount, `A visible trigger must not render smaller than 8px in either axis. ${debugEvidence(evidence)}`).toBe(0);
    if (options.verifyUnauthAuthClick) {
      authPage = await verifyUnauthClickOpensAuthTab(browserContext, page, site, evidence);
    }
    if (options.verifyAuthedReactionHistory) {
      expect(authPage, "Unauth click should open auth.html before sign-in").not.toBeNull();
      if (!authPage) return;
      await signInTestAccount(browserContext);
      signedIn = true;
      await authPage.close().catch(() => {});
      authPage = null;
      await verifyAuthedReactionHistory(browserContext, page, site);
    }
    if (options.verifyPerSiteToggle) {
      await verifyPerSiteToggleDisablesSite(browserContext, page, site);
    }

    // Pure padding by default (0): every step above already waits on its own
    // condition. The env knob stays for local debugging, where a pause between
    // scenarios makes a headed run watchable.
    const stepDelay = Number(process.env.E2E_STEP_DELAY_MS ?? 0);
    if (stepDelay > 0) await page.waitForTimeout(stepDelay);
  } finally {
    await authPage?.close().catch(() => {});
    if (signedIn) await ensureSignedOut(browserContext).catch(() => {});
    await page.close().catch(() => {});
  }
}

async function signInOnSupportedSite(browserContext: BrowserContext, page: Page, site: SupportedSiteScenario, locale = "en"): Promise<MountEvidence> {
  const evidence = await openSupportedSitePage(page, site);
  const authPage = await verifyUnauthClickOpensAuthTab(browserContext, page, site, evidence);
  expect(authPage, "Unauthenticated click should open auth.html").not.toBeNull();
  if (!authPage) return evidence;

  const historyBefore = await historyEntryCount(browserContext);
  await signInTestAccount(browserContext, locale);
  await authPage.close().catch(() => {});
  // The gate casts the pick it held once its tab is back on screen, and the cast lives
  // in that page until the background takes it: a reload before then drops the pick.
  await page.bringToFront();
  await expect
    .poll(async () => (await queuedVoteCount(browserContext)) > 0 || (await historyEntryCount(browserContext)) > historyBefore, {
      message: "the pick the sign-in gate held should be cast once its tab is on screen",
      timeout: 15_000,
    })
    .toBe(true);
  await safeReload(page);
  await settleFullLoad(page);
  await handleKnownInterstitials(page, site);
  await settlePage(page, site);
  return waitForMountEvidence(page, site);
}

async function openSupportedSitePage(page: Page, site: SupportedSiteScenario): Promise<MountEvidence> {
  const navOk = await safeGoto(page, site.url);
  const evidence = await settleAndRequireMount(page, site, { navOk, phase: "initial" });
  expect(evidence.placementOk, debugEvidence(evidence)).toBe(true);
  expect(evidence.missingRequiredHostAncestors, debugEvidence(evidence)).toHaveLength(0);
  return evidence;
}

function localizedAdapterScenario(check: LocalizedAdapterCheck): SupportedSiteScenario {
  const site = supportedSiteScenarios.find((scenario) => scenario.site === check.site && scenario.label === check.label);
  if (!site) {
    throw new Error(`Missing localized adapter scenario: ${check.site} ${check.label}`);
  }
  return site;
}

async function verifyUnauthClickOpensAuthTab(browserContext: BrowserContext, page: Page, site: SupportedSiteScenario, evidence: MountEvidence): Promise<AuthTabHandle | null> {
  const loadedExtensionId = await resolveExtensionId(browserContext);
  expect(loadedExtensionId, "Emojery must be loaded before unauth click can open auth.html").not.toBeNull();
  if (!loadedExtensionId) return null;

  // Locator and keyboard only, never a click at the trigger's measured box: a
  // raw page.mouse.click hits whatever the site paints at that point, so it
  // can "click" without the trigger ever seeing the event - and it keeps
  // reporting success. The keyboard attempts are the trusted fallback.
  const attempts: Array<(trigger: ElementHandle<HTMLElement>) => Promise<void>> = [
    (trigger) => trigger.click({ timeout: 10_000 }),
    async (trigger) => {
      await trigger.focus();
      await page.keyboard.press("Enter");
    },
    async (trigger) => {
      await trigger.focus();
      await page.keyboard.press(" ");
    },
  ];

  // The trigger is re-resolved per attempt: a live feed can swap the post node
  // under it (X's virtualized timeline does exactly that while the ladder runs),
  // and a handle captured once then reports "Element is not attached to the DOM"
  // for every remaining attempt - the ladder fails without ever reaching the
  // mounted button.
  let authPage: AuthTabHandle | null = null;
  let sawTrigger = false;
  for (const attempt of attempts) {
    await page.bringToFront().catch(() => {});
    // Polled: a page still hydrating swaps the row under the host, and the remount
    // leaves a moment with no trigger at all; three attempts read back to back all
    // land in it.
    const trigger = await pollForValue(
      () => findMatchingEmojeryTrigger(page, site),
      (found) => found !== null,
      10_000,
      250,
    );
    if (!trigger) continue;
    sawTrigger = true;
    try {
      await trigger.scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => {});
      // Three-step since the gate moved behind the pick: the trigger click opens the
      // real palette, choosing a reaction raises the gate popover, and only its
      // "Sign in" button opens auth.html. Playwright CSS pierces the overlay
      // root's open shadow to reach the gate button.
      authPage = await authPageFromUserAction(browserContext, loadedExtensionId, async () => {
        await attempt(trigger);
        // The palette opens a beat after the trigger's activation; a pick read before it
        // finds no option, clicks nothing, and the gate it waits for never comes.
        await pollForValue(
          () => visibleReactionOptionCount(page),
          (n) => n > 0,
          10_000,
          250,
        );
        await clickFirstUnselectedReactionOption(page);
        await page.locator(`.${GATE_SIGNIN_CLASS}`).click({ timeout: 10_000 });
      });
    } finally {
      await trigger.dispose().catch(() => {});
    }
    if (authPage) return authPage;
  }

  expect(sawTrigger, debugEvidence(evidence)).toBe(true);
  expect(authPage, `${site.label}: unauthenticated visible Emojery button should open auth.html`).not.toBeNull();
  return authPage;
}

async function verifyAuthedReactionHistory(browserContext: BrowserContext, page: Page, site: SupportedSiteScenario): Promise<void> {
  const navOk = await safeReload(page);
  const evidence = await settleAndRequireMount(page, site, { navOk, phase: "after-signin" });

  const picked = await pickReactionOnMatchingHost(page, site, evidence);
  const { page: historyPage, snapshot, shouldClose } = await openLatestHistoryReactionPage(browserContext, picked, site.site === "reddit" ? page : undefined);
  try {
    await historyPage.bringToFront();
    expect(snapshot.url, "History URL must be an absolute URL").toMatch(/^https?:\/\//);
    await historyPage.waitForLoadState("domcontentloaded", { timeout: 45_000 });
    await historyPage.waitForLoadState("load", { timeout: 45_000 }).catch(() => {});
    const historyEvidence = await waitForMountEvidence(historyPage, site);
    // Same tightly-guarded login-wall/anti-bot skip as the initial load (see
    // settleAndRequireMount).
    await skipWithShot(historyPage, site, isNoActionSurface(historyEvidence), `No action surface on the history URL for ${site.site} (login wall / anti-bot): ${debugEvidence(historyEvidence)}`, "no-action-surface-history-url");
    let observedReaction = await waitForReactionOnHistoryPage(historyPage, site, picked);
    if (observedReaction !== picked.reaction) {
      await historyPage.reload({ waitUntil: "domcontentloaded" });
      await historyPage.waitForLoadState("load", { timeout: 45_000 }).catch(() => {});
      observedReaction = await waitForReactionOnHistoryPage(historyPage, site, picked);
    }
    expect(observedReaction, `History URL ${snapshot.url} should show the user's reaction`).toBe(picked.reaction);
  } finally {
    if (shouldClose) await historyPage.close().catch(() => {});
  }
}

async function verifyPerSiteToggleDisablesSite(browserContext: BrowserContext, page: Page, site: SupportedSiteScenario): Promise<void> {
  let disabled = false;
  try {
    await setSiteEnabledFromPopup(browserContext, site.site, false);
    disabled = true;

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForLoadState("load", { timeout: 45_000 }).catch(() => {});
    await handleKnownInterstitials(page, site);
    await settlePage(page, site);

    // A disabled site still stamps [data-khasky-emojery-mounted]: mount.ts claims the anchor
    // BEFORE reading settings, so "anchors present + zero hosts" is the disabled signature. If
    // that ordering ever flips, this wait times out instead of failing meaningfully.
    const disabledEvidence = await waitForDisabledSiteEvidence(page, site);
    // Same tightly-guarded login-wall/anti-bot skip as the initial load (see
    // settleAndRequireMount): without it a wall on the post-toggle reload times out and reports
    // "expected [] not to have length 0".
    await skipWithShot(page, site, isNoActionSurface(disabledEvidence), `No action surface after disabling ${site.site} in the popup (login wall / anti-bot): ${debugEvidence(disabledEvidence)}`, "no-action-surface-per-site-off");
    expect(disabledEvidence.matchingAnchorKeys, keyMatchDiagnostic(site, disabledEvidence)).not.toHaveLength(0);
    expect(disabledEvidence.matchingHostCount, debugEvidence(disabledEvidence)).toBe(0);
    expect(disabledEvidence.visibleMatchingHostCount, debugEvidence(disabledEvidence)).toBe(0);
  } finally {
    if (disabled) {
      await setSiteEnabledFromPopup(browserContext, site.site, true);
    }
  }
}

function pickerBehaviorScenario(): SupportedSiteScenario {
  const site = supportedSiteScenarios.find((scenario) => scenario.site === "github");
  if (!site) throw new Error("Missing GitHub supported-site scenario");
  return site;
}
