// SPDX-License-Identifier: GPL-3.0-or-later
//
// The live-site scenario table the unauthenticated e2e suite drives: one entry
// per public URL a supported site must keep mounting the picker on. Kept out of
// site-injection.spec.ts so adding-a-site step 9 is a small data edit, and so the
// registry-coverage guard (src/shared/e2e-site-coverage.test.ts) can import it
// without pulling in Playwright.
//
// Data only - no Playwright import, no env read at module load. `urlKey` is the
// `E2E_URL_<KEY>` suffix; the spec resolves it through envUrl() at import time.
import type { SupportedSite } from "../src/shared/sites";

// Derived from the site registry: adding a row to SUPPORTED_SITES widens this
// union, and the coverage guard then demands a scenario for the new site.
export type SiteId = SupportedSite;
export interface SiteScenarioSpec {
  site: SiteId;
  label: string;
  urlKey: string;
  mountKeyPattern: string;
  nativeSelectors: string[];
  /** Exact visible labels of the same native controls, for a surface that names them
   *  by TEXT with no aria-label (Facebook logged out). Read by the selector-drift probe
   *  alone, which ORs it with `nativeSelectors`; the mount-evidence probe matches
   *  selectors only, so such a surface reaches it with no native to place against. */
  nativeTextLabels?: string[];
  containerSelectors: string[];
  requiredHostAncestorSelectors?: string[];
  maxHosts?: number;
  maxVerticalDistance?: number;
  maxHorizontalDistance?: number;
  scrollSteps?: number[];
  settleMs?: number;
  isolatedContext?: boolean;
  expectHiddenNativeOnReplace?: boolean;
  /** Selectors for the native control the picker REPLACES (the Like), asserted
   *  fully invisible page-wide under replaceNative. Opt-in per scenario: only
   *  safe where the page renders no other legitimate match (e.g. the IG reel
   *  permalink - a /p/ post page also has per-comment hearts). Catches the
   *  stale-hide regression where SOMETHING got hidden (hiddenNativeCount > 0)
   *  while the real Like stayed visible. */
  replacedNativeInvisibleSelectors?: string[];
  /** What glyph-size.spec.ts sizes the trigger against. Unset: the icons the site draws
   *  inside `nativeSelectors`. `"text"`: a surface with no icon beside the trigger (a
   *  score column), judged against the text of those controls instead - any picture
   *  that does sit there is decoration that comes and goes with the content (an award
   *  badge), not an icon the trigger should match. */
  glyphReference?: "text";
}

export const SUPPORTED_SITE_SCENARIOS: SiteScenarioSpec[] = [
  {
    site: "x",
    label: "X profile feed",
    urlKey: "X_USER",
    mountKeyPattern: "^x:\\d+$",
    nativeSelectors: [
      'article[data-testid="tweet"] button[data-testid="like"]',
      'article[data-testid="tweet"] button[data-testid="unlike"]',
      'article[data-testid="tweet"] button[aria-label$=". Like" i]',
      'article[data-testid="tweet"] button[aria-label$=". Unlike" i]',
      // Logged-out X (no testid): match the Like control by its stable action
      // ICON, which is language-independent - so this unauth check VERIFIES the
      // mount in EVERY language instead of skipping (anti-bot) or only English.
      'article button:has(svg[data-icon^="icon-heart" i])',
      // The same icon drawn from a sprite: `<svg><use href="#icon-heart">`.
      'article button:has(svg use[href^="#icon-heart" i])',
    ],
    containerSelectors: ['article[data-testid="tweet"]', 'div[role="group"][aria-label]', "article[data-tweet-id]", "article"],
    scrollSteps: [0, 450, 900, 1350, 1800],
    settleMs: 4_000,
  },
  {
    site: "x",
    label: "X status detail",
    urlKey: "X_POST",
    mountKeyPattern: "^x:",
    nativeSelectors: [
      'article[data-testid="tweet"] button[data-testid="like"]',
      'article[data-testid="tweet"] button[data-testid="unlike"]',
      'article[data-testid="tweet"] button[aria-label$=". Like" i]',
      'article[data-testid="tweet"] button[aria-label$=". Unlike" i]',
      // Logged-out (incognito) status page: Like by language-independent icon.
      'article button:has(svg[data-icon^="icon-heart" i])',
      // The same icon drawn from a sprite: `<svg><use href="#icon-heart">`.
      'article button:has(svg use[href^="#icon-heart" i])',
    ],
    containerSelectors: ['article[data-testid="tweet"]', 'div[role="group"][aria-label]', "article[data-tweet-id]", "article"],
    scrollSteps: [0, 450, 900],
    settleMs: 4_000,
    maxHosts: 1,
  },
  {
    site: "threads",
    label: "Threads profile feed",
    urlKey: "THREADS_USER",
    mountKeyPattern: "^threads:",
    // See the post-detail scenario below for the <title> match.
    nativeSelectors: ['svg[aria-label="Like"][role="img"]', 'svg[aria-label="Liked"][role="img"]', 'svg[aria-label="Unlike"][role="img"]', 'svg[role="img"][aria-label]', 'svg[role="img"]:has(> title)'],
    containerSelectors: ['a[href*="/post/"]', '[role="main"]', "main"],
    scrollSteps: [0, 450, 900, 1400, 1900],
    settleMs: 3_000,
  },
  {
    site: "threads",
    label: "Threads post detail",
    urlKey: "THREADS_POST",
    mountKeyPattern: "^threads:",
    // Threads also serves a variant that names each action icon with a child <title>
    // instead of aria-label, and with no role=main around the post - seen on a cold
    // profile. Without the <title> match that variant has no native near the row at all.
    nativeSelectors: ['svg[aria-label="Like"][role="img"]', 'svg[aria-label="Liked"][role="img"]', 'svg[aria-label="Unlike"][role="img"]', 'svg[role="img"][aria-label]', 'svg[role="img"]:has(> title)'],
    containerSelectors: ['a[href*="/post/"]', '[role="main"]', "main"],
    scrollSteps: [0, 450, 900, 1400],
    settleMs: 3_000,
    maxHosts: 1,
  },
  {
    site: "youtube",
    label: "YouTube watch actions",
    urlKey: "YOUTUBE",
    mountKeyPattern: "^youtube:",
    nativeSelectors: ["#top-level-buttons-computed", "segmented-like-dislike-button-view-model", ".ytSegmentedLikeDislikeButtonViewModelSegmentedButtonsWrapper", "ytd-segmented-like-dislike-button-renderer", "like-button-view-model", 'button[aria-label^="like this video" i]', 'button[aria-label^="I like this" i]'],
    containerSelectors: ["#menu.ytd-watch-metadata #top-level-buttons-computed", "ytd-watch-metadata #top-level-buttons-computed", "ytd-menu-renderer #top-level-buttons-computed"],
    requiredHostAncestorSelectors: ["#top-level-buttons-computed"],
    settleMs: 4_000,
    maxHosts: 1,
  },
  {
    site: "youtube",
    label: "YouTube Shorts vertical actions",
    urlKey: "YOUTUBE_SHORTS",
    mountKeyPattern: "^youtube:",
    nativeSelectors: [
      "reel-action-bar-view-model like-button-view-model",
      "reel-action-bar-view-model segmented-like-dislike-button-view-model",
      'reel-action-bar-view-model button[aria-label^="Like" i]',
      ".ytwReelActionBarViewModelHost like-button-view-model",
      ".ytwReelActionBarViewModelHost segmented-like-dislike-button-view-model",
      '.ytwReelActionBarViewModelHost button[aria-label^="Like" i]',
    ],
    containerSelectors: ["reel-action-bar-view-model", ".ytwReelActionBarViewModelHost", "ytd-reel-video-renderer"],
    settleMs: 4_000,
    maxHosts: 1,
    maxVerticalDistance: 260,
    maxHorizontalDistance: 220,
  },
  {
    site: "github",
    label: "GitHub repo header",
    urlKey: "GITHUB",
    mountKeyPattern: "^github:",
    // The logged-out star control is an `<a>` to /login, so every button/form
    // entry below it is dead in this suite and only the count `<span>` matched -
    // which carries no icon, and left glyph-size.spec.ts with no reference size
    // to compare the trigger against (it skipped GitHub entirely). The octicon
    // match is locale-independent and covers the starred state (`octicon-star-fill`).
    nativeSelectors: [
      'a[data-testid="star-button"]',
      'a.btn:has(svg[class*="octicon-star"])',
      "#repo-stars-counter-star",
      'div[data-component="ReactStarringButton"]',
      'form[action$="/star"]',
      'form[action$="/unstar"]',
      'button[aria-label^="Star "][aria-label*="/"]',
      'button[aria-label^="Unstar "][aria-label*="/"]',
      'button[data-testid$="star-button"]',
    ],
    containerSelectors: ['ul[data-testid="repo-header-actions"]', "ul.pagehead-actions", "#repository-details-container", '[data-testid="repos-header-action-bar"]', 'react-app[app-name="react-code-view"]'],
    maxHosts: 1,
  },
  {
    site: "gitlab",
    label: "GitLab project header",
    urlKey: "GITLAB",
    mountKeyPattern: "^gitlab:",
    nativeSelectors: ['[data-testid="star-button"]', '[data-testid="star-count"]', ".project-repo-buttons .star-btn", ".project-repo-buttons .star-count", 'a[href$="/-/starrers"]', 'button[title*="star" i]', 'a[title*="star" i]'],
    containerSelectors: [".panel-header .project-repo-buttons", ".project-home-panel .project-repo-buttons", "header.project-home-panel .project-repo-buttons"],
    maxHosts: 1,
  },
  {
    site: "amazon",
    label: "Amazon US product page",
    urlKey: "AMAZON_US",
    mountKeyPattern: "^amazon:",
    nativeSelectors: ["#averageCustomerReviews_feature_div", "#averageCustomerReviews", "#acrPopover", '[data-feature-name="averageCustomerReviews"]', "#rightCol .a-box-group", "#desktop_buybox .a-box-group", "#buybox .a-box-group", "#outOfStockBuyBox_feature_div", "#outOfStock", "#availability_feature_div"],
    containerSelectors: ["#centerCol", "#rightCol", "#desktop_buybox", "#buybox"],
    maxVerticalDistance: 220,
    maxHorizontalDistance: 900,
    maxHosts: 1,
  },
  {
    site: "amazon",
    label: "Amazon CA product page",
    urlKey: "AMAZON_CA",
    mountKeyPattern: "^amazon:",
    nativeSelectors: ["#averageCustomerReviews_feature_div", "#averageCustomerReviews", "#acrPopover", '[data-feature-name="averageCustomerReviews"]', "#rightCol .a-box-group", "#desktop_buybox .a-box-group", "#buybox .a-box-group", "#outOfStockBuyBox_feature_div", "#outOfStock", "#availability_feature_div"],
    containerSelectors: ["#centerCol", "#rightCol", "#desktop_buybox", "#buybox"],
    maxVerticalDistance: 220,
    maxHorizontalDistance: 900,
    maxHosts: 1,
    expectHiddenNativeOnReplace: false,
  },
  {
    site: "rottentomatoes",
    label: "Rotten Tomatoes movie page",
    urlKey: "ROTTENTOMATOES_MOVIE",
    mountKeyPattern: "^rottentomatoes:(?:m|tv)/",
    // Rotten Tomatoes has no native reaction control, so the Tomatometer /
    // Popcornmeter surface is what the trigger is placed against. These are the
    // card's light-DOM slotted nodes, not its shadow tree.
    nativeSelectors: ['media-scorecard [slot="critics-score"]', 'media-scorecard [slot="audience-score"]', 'media-scorecard [slot="critics-score-type"]', 'media-scorecard [slot="audience-score-type"]', "media-scorecard"],
    containerSelectors: ["media-scorecard", "div.media-scorecard", "#main-page-content"],
    maxHosts: 1,
    // With no native control to stand in for, "Hide original buttons" has
    // nothing to hide on this site.
    expectHiddenNativeOnReplace: false,
  },
  {
    site: "rottentomatoes",
    label: "Rotten Tomatoes TV season page",
    urlKey: "ROTTENTOMATOES_TV",
    mountKeyPattern: "^rottentomatoes:(?:m|tv)/",
    nativeSelectors: ['media-scorecard [slot="critics-score"]', 'media-scorecard [slot="audience-score"]', 'media-scorecard [slot="critics-score-type"]', 'media-scorecard [slot="audience-score-type"]', "media-scorecard"],
    containerSelectors: ["media-scorecard", "div.media-scorecard", "#main-page-content"],
    maxHosts: 1,
    expectHiddenNativeOnReplace: false,
  },
  {
    site: "tmdb",
    label: "TMDB movie page",
    urlKey: "TMDB_MOVIE",
    mountKeyPattern: "^tmdb:(?:movie|tv|collection)/\\d+$",
    // The header controls the trigger has to land beside: the score row TMDB's
    // own reactions live in, and the icon row below it. Narrower than the set
    // replaceNative hides, which is the reactions alone (adapters/tmdb.ts).
    nativeSelectors: [".actions #vibes_label", ".actions ul.consensus_reaction_items", ".actions .user_score_chart", "ul.auto.actions #favourite", "ul.auto.actions #watchlist"],
    containerSelectors: [".actions", ".header_poster_wrapper", "#original_header"],
    maxHosts: 1,
  },
  {
    site: "tmdb",
    label: "TMDB TV series page",
    urlKey: "TMDB_TV",
    mountKeyPattern: "^tmdb:(?:movie|tv|collection)/\\d+$",
    nativeSelectors: [".actions #vibes_label", ".actions ul.consensus_reaction_items", ".actions .user_score_chart", "ul.auto.actions #favourite", "ul.auto.actions #watchlist"],
    containerSelectors: [".actions", ".header_poster_wrapper", "#original_header"],
    maxHosts: 1,
  },
  {
    site: "tmdb",
    label: "TMDB collection page",
    urlKey: "TMDB_COLLECTION",
    mountKeyPattern: "^tmdb:(?:movie|tv|collection)/\\d+$",
    // A collection header carries the score alone - no Vibe pill, no reaction
    // strip, so there is nothing for "Hide original buttons" to hide here.
    nativeSelectors: [".actions .user_score_chart", ".actions"],
    containerSelectors: [".actions", "section.header", "#original_header"],
    maxHosts: 1,
    expectHiddenNativeOnReplace: false,
  },
  {
    site: "imdb",
    label: "IMDb movie page",
    urlKey: "IMDB_MOVIE",
    mountKeyPattern: "^imdb:tt\\d+$",
    // The hero rating bar, by the testids that survive IMDb's per-build class
    // names. Nothing here is hidden under replaceNative: the star is a 1-10
    // rating, not a reaction the picker stands in for.
    nativeSelectors: ['[data-testid="hero-rating-bar__aggregate-rating"]', '[data-testid="hero-rating-bar__user-rating"]', '[data-testid="hero-rating-bar__popularity"]'],
    containerSelectors: ['[data-testid="hero-parent"]', "section.ipc-page-section", "main"],
    maxHosts: 1,
    expectHiddenNativeOnReplace: false,
  },
  {
    site: "imdb",
    label: "IMDb TV episode page",
    urlKey: "IMDB_EPISODE",
    mountKeyPattern: "^imdb:tt\\d+$",
    nativeSelectors: ['[data-testid="hero-rating-bar__aggregate-rating"]', '[data-testid="hero-rating-bar__user-rating"]', '[data-testid="hero-rating-bar__popularity"]'],
    containerSelectors: ['[data-testid="hero-parent"]', "section.ipc-page-section", "main"],
    maxHosts: 1,
    expectHiddenNativeOnReplace: false,
  },
  {
    site: "metacritic",
    label: "Metacritic movie page",
    urlKey: "METACRITIC_MOVIE",
    mountKeyPattern: "^metacritic:(?:movie|tv|game)/",
    // The hero's score column, which the trigger sits at the foot of. Nothing
    // here is hidden under replaceNative: My Score is a rating and a review
    // form, not a reaction the picker stands in for.
    nativeSelectors: ['[data-testid="product-score"]', '[data-testid="global-score"]', ".hero-scores", ".product-hero__scores"],
    containerSelectors: [".product-hero", '[data-testid="product-hero"]', "main"],
    maxHosts: 1,
    expectHiddenNativeOnReplace: false,
    // No icon sits beside the trigger; the Must-See/Must-Play badge by the Metascore
    // shows only on acclaimed titles and is not one.
    glyphReference: "text",
  },
  {
    site: "metacritic",
    label: "Metacritic game page",
    urlKey: "METACRITIC_GAME",
    mountKeyPattern: "^metacritic:(?:movie|tv|game)/",
    nativeSelectors: ['[data-testid="product-score"]', '[data-testid="global-score"]', ".hero-scores", ".product-hero__scores"],
    containerSelectors: [".product-hero", '[data-testid="product-hero"]', "main"],
    maxHosts: 1,
    expectHiddenNativeOnReplace: false,
    glyphReference: "text",
  },
  {
    site: "metacritic",
    label: "Metacritic TV season page",
    urlKey: "METACRITIC_TV_SEASON",
    mountKeyPattern: "^metacritic:(?:movie|tv|game)/",
    nativeSelectors: ['[data-testid="product-score"]', '[data-testid="global-score"]', ".hero-scores", ".product-hero__scores"],
    containerSelectors: [".product-hero", '[data-testid="product-hero"]', "main"],
    maxHosts: 1,
    expectHiddenNativeOnReplace: false,
    glyphReference: "text",
  },
  {
    site: "opencritic",
    label: "OpenCritic game page",
    urlKey: "OPENCRITIC_GAME",
    mountKeyPattern: "^opencritic:\\d+$",
    // The header card's own action row and score orbs. Nothing here is hidden
    // under replaceNative: Rate is a score and the rest are lists, not
    // reactions the picker stands in for.
    nativeSelectors: [".action-buttons", ".action-buttons .rate-button", ".action-buttons .favorite-button", "app-game-scores-display", "app-score-orb"],
    containerSelectors: [".header-card", "app-game-overview", "main"],
    maxHosts: 1,
    expectHiddenNativeOnReplace: false,
  },
  {
    site: "bluesky",
    label: "Bluesky profile feed",
    urlKey: "BLUESKY_USER",
    mountKeyPattern: "^bluesky:[a-z0-9.-]+/[2-7a-z]{13}$",
    nativeSelectors: ['[data-testid="likeBtn"]'],
    containerSelectors: ['[data-testid^="feedItem-by-"]'],
    scrollSteps: [0, 450, 900],
    settleMs: 4_000,
  },
  {
    site: "bluesky",
    label: "Bluesky post detail",
    urlKey: "BLUESKY_POST",
    mountKeyPattern: "^bluesky:[a-z0-9.-]+/[2-7a-z]{13}$",
    nativeSelectors: ['[data-testid="likeBtn"]'],
    containerSelectors: ['[data-testid^="postThreadItem-by-"]'],
    settleMs: 4_000,
    maxHosts: 1,
  },
  {
    site: "mastodon",
    label: "Mastodon profile feed",
    urlKey: "MASTODON_USER",
    mountKeyPattern: "^mastodon:\\d+$",
    nativeSelectors: ['article[data-id] footer button:has(svg[class*="like_burst" i])'],
    containerSelectors: ["article[data-id]"],
    scrollSteps: [0, 450, 900],
    settleMs: 4_000,
  },
  {
    site: "mastodon",
    label: "Mastodon post detail",
    urlKey: "MASTODON_POST",
    mountKeyPattern: "^mastodon:\\d+$",
    nativeSelectors: ['article[data-id] footer button:has(svg[class*="like_burst" i])'],
    containerSelectors: ["article[data-id]"],
    settleMs: 4_000,
    maxHosts: 1,
  },
  {
    site: "minds",
    label: "Minds profile feed",
    urlKey: "MINDS_USER",
    mountKeyPattern: "^minds:\\d+$",
    nativeSelectors: ['m-activity__toolbar [data-ref="data-minds-thumbs-up-button"]'],
    containerSelectors: ["m-activity"],
    scrollSteps: [0, 450, 900],
    settleMs: 4_000,
  },
  {
    site: "minds",
    label: "Minds post detail",
    urlKey: "MINDS_POST",
    mountKeyPattern: "^minds:\\d+$",
    nativeSelectors: ['m-activity__toolbar [data-ref="data-minds-thumbs-up-button"]'],
    containerSelectors: ["m-activity"],
    settleMs: 4_000,
    maxHosts: 1,
  },
  {
    site: "truthsocial",
    label: "Truth Social profile feed",
    urlKey: "TRUTHSOCIAL_USER",
    mountKeyPattern: "^truthsocial:\\d+$",
    nativeSelectors: ['[data-testid="status-action-bar"] button[aria-label="Like"]'],
    containerSelectors: ['[id^="status-"]'],
    scrollSteps: [0, 450, 900],
    settleMs: 4_000,
  },
  {
    site: "truthsocial",
    label: "Truth Social post detail",
    urlKey: "TRUTHSOCIAL_POST",
    mountKeyPattern: "^truthsocial:\\d+$",
    nativeSelectors: ['[data-testid="status-action-bar"] button[aria-label="Like"]'],
    containerSelectors: ['[id^="status-"]'],
    settleMs: 4_000,
    maxHosts: 1,
  },
  {
    site: "tumblr",
    label: "Tumblr profile feed",
    urlKey: "TUMBLR_USER",
    mountKeyPattern: "^tumblr:\\d+$",
    nativeSelectors: ['[data-id] article footer button[aria-label="Like"]'],
    containerSelectors: ["[data-id]"],
    scrollSteps: [0, 450, 900],
    settleMs: 4_000,
  },
  {
    site: "tumblr",
    label: "Tumblr post detail",
    urlKey: "TUMBLR_POST",
    mountKeyPattern: "^tumblr:\\d+$",
    nativeSelectors: ['[data-id] article footer button[aria-label="Like"]'],
    containerSelectors: ["[data-id]"],
    settleMs: 4_000,
    maxHosts: 1,
  },
  {
    site: "wonderful",
    label: "wonderful.dev profile feed",
    urlKey: "WONDERFUL_USER",
    mountKeyPattern: "^wonderful:thread_[a-z0-9]{24}$",
    nativeSelectors: ['[id^="timeline_thread_"] button:has(svg)'],
    containerSelectors: ['[id^="timeline_thread_"]'],
    scrollSteps: [0, 450, 900],
    settleMs: 4_000,
    // Signed out, the site offers no reaction of its own to hide.
    expectHiddenNativeOnReplace: false,
  },
  {
    site: "wonderful",
    label: "wonderful.dev post detail",
    urlKey: "WONDERFUL_POST",
    mountKeyPattern: "^wonderful:thread_[a-z0-9]{24}$",
    nativeSelectors: ['[id^="timeline_thread_"] button:has(svg)'],
    containerSelectors: ['[id^="timeline_thread_"]'],
    settleMs: 4_000,
    maxHosts: 1,
    // Signed out, the site offers no reaction of its own to hide.
    expectHiddenNativeOnReplace: false,
  },
  {
    site: "steam",
    label: "Steam game page",
    urlKey: "STEAM_GAME",
    mountKeyPattern: "^steam:\\d+$",
    nativeSelectors: ["#userReviews", "#userReviews .user_reviews_summary_row"],
    containerSelectors: [".glance_ctn"],
    maxHosts: 1,
    expectHiddenNativeOnReplace: false,
  },
  {
    site: "steam",
    label: "Steam game page with a long review verdict",
    urlKey: "STEAM_GAME_LONG_VERDICT",
    mountKeyPattern: "^steam:\\d+$",
    // No room beside the verdict, so the trigger sits on the release date line.
    nativeSelectors: ["#userReviews", "#userReviews .user_reviews_summary_row"],
    containerSelectors: [".glance_ctn"],
    maxHosts: 1,
    expectHiddenNativeOnReplace: false,
  },
  {
    site: "facebook",
    label: "Facebook public page feed",
    urlKey: "FACEBOOK_PAGE",
    mountKeyPattern: "^facebook:",
    nativeSelectors: ['[role="button"][aria-label*="Like" i]', '[role="button"][aria-label*="Comment" i]', '[role="button"][aria-label*="Share" i]'],
    nativeTextLabels: ["Like", "Comment", "Share"],
    containerSelectors: ['[role="article"]', '[data-pagelet^="FeedUnit"]', "[aria-posinset]"],
    scrollSteps: [0, 450, 800, 1200, 1600, 2200],
    settleMs: 4_000,
    maxVerticalDistance: 260,
    maxHorizontalDistance: 900,
  },
  {
    site: "facebook",
    label: "Facebook post detail",
    urlKey: "FACEBOOK_POST",
    // A single-photo post keys on its media id (`photo:<media>` - the
    // identity shared with the photo viewer and feed card); text/video posts key
    // on the pfbid/numeric story token. All are valid URL-derivable keys.
    //
    // The one pattern nothing else can check: facebook and gitlab are excluded from the
    // registry's unit guard (src/shared/e2e-site-coverage.test.ts - their keys need page
    // state), so a drift here can only surface as a red live mount. site-injection's keyMatchDiagnostic
    // prints the keys the page derived next to this pattern, which is what tells a stale
    // pattern from a real mount regression.
    mountKeyPattern: "^facebook:(photo:\\d|pfbid|\\d)",
    nativeSelectors: ['[role="button"][aria-label*="Like" i]', '[role="button"][aria-label*="Comment" i]', '[role="button"][aria-label*="Share" i]'],
    nativeTextLabels: ["Like", "Comment", "Share"],
    containerSelectors: ['[role="article"]', '[data-pagelet^="FeedUnit"]', "[aria-posinset]"],
    scrollSteps: [0, 450, 800, 1200],
    settleMs: 4_000,
    maxVerticalDistance: 260,
    maxHorizontalDistance: 900,
    maxHosts: 1,
  },
  {
    site: "facebook",
    label: "Facebook reel vertical actions",
    urlKey: "FACEBOOK_REEL",
    mountKeyPattern: "^facebook:",
    nativeSelectors: ['[role="button"][aria-label*="Like" i]', '[role="button"][aria-label*="Comment" i]', '[role="button"][aria-label*="Share" i]'],
    nativeTextLabels: ["Like", "Comment", "Share"],
    containerSelectors: ['[role="article"]', '[role="main"]', "[data-video-id]", '[data-pagelet*="Reel" i]'],
    scrollSteps: [0, 450],
    settleMs: 4_000,
    maxHosts: 1,
    maxVerticalDistance: 320,
    maxHorizontalDistance: 900,
  },
  {
    site: "instagram",
    label: "Instagram public post",
    urlKey: "INSTAGRAM_POST",
    mountKeyPattern: "^instagram:",
    nativeSelectors: ['svg[aria-label="Like"]', 'svg[aria-label="Unlike"]', 'svg[role="img"][aria-label]'],
    containerSelectors: ["article", 'a[href*="/p/"]', 'a[href*="/reel/"]'],
    scrollSteps: [0, 400, 800],
    settleMs: 4_000,
    maxHosts: 1,
  },
  {
    site: "instagram",
    label: "Instagram reel vertical actions",
    urlKey: "INSTAGRAM_REEL",
    mountKeyPattern: "^instagram:",
    nativeSelectors: ['svg[aria-label="Like"]', 'svg[aria-label="Unlike"]', 'svg[role="img"][aria-label]'],
    containerSelectors: ["article", '[role="main"]', 'a[href*="/reel/"]', 'a[href*="/reels/"]'],
    scrollSteps: [0, 400],
    settleMs: 4_000,
    maxHosts: 1,
    maxVerticalDistance: 320,
    maxHorizontalDistance: 900,
    // The reel permalink renders exactly one Like (the action bar's); a stale
    // pre-hydration hide once left it visible while hiding an SSR leftover.
    replacedNativeInvisibleSelectors: ['svg[aria-label="Like"]', 'svg[aria-label="Unlike"]'],
  },
  {
    site: "reddit",
    label: "Reddit home feed",
    urlKey: "REDDIT_HOME",
    mountKeyPattern: "^reddit:t3_",
    nativeSelectors: ['shreddit-vote-animations[thing-id^="t3_"]', 'rpl-action-bar[post-id^="t3_"]', 'shreddit-post[id^="t3_"]'],
    containerSelectors: ['shreddit-post[id^="t3_"]', "article"],
    scrollSteps: [0, 500, 900, 1300, 1800],
    settleMs: 3_000,
    isolatedContext: true,
  },
  {
    site: "reddit",
    label: "Reddit post",
    urlKey: "REDDIT_POST",
    mountKeyPattern: "^reddit:t3_",
    nativeSelectors: ['shreddit-vote-animations[thing-id^="t3_"]', 'rpl-action-bar[post-id^="t3_"]', 'shreddit-post[id^="t3_"]'],
    containerSelectors: ['shreddit-post[id^="t3_"]', "article"],
    scrollSteps: [0, 350, 650, 950],
    settleMs: 3_000,
    maxHosts: 1,
    isolatedContext: true,
  },
  {
    site: "reddit",
    label: "Reddit user profile feed",
    urlKey: "REDDIT_USER",
    mountKeyPattern: "^reddit:t[13]_",
    nativeSelectors: ['shreddit-vote-animations[thing-id^="t3_"]', 'rpl-action-bar[post-id^="t3_"]', 'shreddit-post[id^="t3_"]', '[data-testid="comment"]'],
    containerSelectors: ['shreddit-post[id^="t3_"]', "article", '[data-testid="comment"]'],
    scrollSteps: [0, 500, 900, 1300, 1800],
    settleMs: 3_000,
    isolatedContext: true,
  },
];
