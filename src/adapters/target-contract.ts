// SPDX-License-Identifier: GPL-3.0-or-later
//
// The URL->target-id derivation as a pure function, for the sites whose id is
// URL-derivable. Every row calls the adapter's own exported parser and its own
// `<site>TargetFromRef` (the ref->target half of the wire contract) - the two
// functions the shipped scan runs - so this can be exercised without a page and
// cannot drift from what a real page emits.
//
// Test-only: nothing in the shipped bundle imports this, and a drift between the
// switch/host-gating here and the adapters fails lockstep.test.ts.
//
// GitLab and Facebook are absent because their canonical id depends on page
// state beyond the URL (GitLab's numeric project id, Facebook's DOM-resolved
// photo/lazy-permalink identity).
import type { TargetRef } from "../shared/adapter";
import { detectSupportedSite } from "../shared/sites";
import { amazonTargetFromAsin, asinFromPathname } from "./amazon";
import { blueskyTargetFromRef, extractBlueskyPostRef } from "./bluesky";
import { githubTargetFromRef, repoRefFromHref } from "./github";
import { extractImdbTitleRef, imdbTargetFromRef } from "./imdb";
import { extractInstagramShortcode, instagramTargetFromRef } from "./instagram";
import { extractMastodonStatusRef, mastodonTargetFromRef } from "./mastodon";
import { extractMetacriticProductRef, metacriticTargetFromRef } from "./metacritic";
import { extractMindsPostRef, mindsTargetFromRef } from "./minds";
import { extractOpenCriticGameRef, opencriticTargetFromRef } from "./opencritic";
import { extractRedditPostRef, redditTargetFromRef } from "./reddit";
import { extractRottenTomatoesTitleRef, rottentomatoesTargetFromRef } from "./rottentomatoes";
import { extractSteamAppRef, steamTargetFromRef } from "./steam";
import { extractThreadsPostRef, threadsTargetFromRef } from "./threads";
import { extractTmdbTitleRef, tmdbTargetFromRef } from "./tmdb";
import { extractTruthSocialPostRef, truthsocialTargetFromRef } from "./truthsocial";
import { extractTumblrPostRef, tumblrTargetFromRef } from "./tumblr";
import { extractWonderfulPostRef, wonderfulTargetFromRef } from "./wonderful";
import { extractXStatusRef, xTargetFromRef } from "./x";
import { extractYouTubeVideoRef, youtubeTargetFromRef } from "./youtube";

interface DerivedTarget {
  targetId: string;
  /** A canonical URL that re-derives to the same id. Regional hosts (Amazon) store
   *  their own host; only the id is contractual. */
  url: string;
}

export const URL_DERIVABLE_SITES = ["x", "youtube", "reddit", "instagram", "threads", "github", "amazon", "rottentomatoes", "tmdb", "imdb", "metacritic", "opencritic", "bluesky", "mastodon", "minds", "truthsocial", "tumblr", "wonderful", "steam"] as const;

function derived(target: TargetRef | null): DerivedTarget | null {
  return target ? { targetId: target.targetId, url: target.url } : null;
}

// Amazon's id parser takes a PATHNAME, so it never sees the URL's authority -
// without this gate `https://evil.example/dp/<asin>` would derive a live
// product key. Gated with the run-host contract (`detectSupportedSite`) rather
// than the parse-host list, so the regional storefronts Amazon's `hostRegex`
// covers (amazon.nl, amazon.com.tr) still derive. Every other site here parses
// an href through `parseSiteHref`, which host-gates already.
function amazonPathname(url: string): string | null {
  try {
    const parsed = new URL(url);
    return detectSupportedSite(parsed.hostname) === "amazon" ? parsed.pathname : null;
  } catch {
    return null;
  }
}

export function deriveTargetFromUrl(site: string, url: string): DerivedTarget | null {
  switch (site) {
    case "x": {
      const ref = extractXStatusRef(url);
      return derived(ref && xTargetFromRef(ref));
    }
    case "youtube": {
      const ref = extractYouTubeVideoRef(url);
      return derived(ref && youtubeTargetFromRef(ref));
    }
    case "reddit": {
      const ref = extractRedditPostRef(url);
      return derived(ref && redditTargetFromRef(ref));
    }
    case "instagram": {
      // The adapter keys on the BARE shortcode (instagram.ts extractTarget), so
      // a post and its reel viewer converge; the canonical URL keeps the kind.
      const ref = extractInstagramShortcode(url);
      return derived(ref && instagramTargetFromRef(ref));
    }
    case "threads": {
      const ref = extractThreadsPostRef(url);
      return derived(ref && threadsTargetFromRef(ref));
    }
    case "github": {
      const ref = repoRefFromHref(url);
      return derived(ref && githubTargetFromRef(ref));
    }
    case "rottentomatoes": {
      const ref = extractRottenTomatoesTitleRef(url);
      return derived(ref && rottentomatoesTargetFromRef(ref));
    }
    case "tmdb": {
      const ref = extractTmdbTitleRef(url);
      return derived(ref && tmdbTargetFromRef(ref));
    }
    case "imdb": {
      const ref = extractImdbTitleRef(url);
      return derived(ref && imdbTargetFromRef(ref));
    }
    case "metacritic": {
      const ref = extractMetacriticProductRef(url);
      return derived(ref && metacriticTargetFromRef(ref));
    }
    case "opencritic": {
      const ref = extractOpenCriticGameRef(url);
      return derived(ref && opencriticTargetFromRef(ref));
    }
    case "bluesky": {
      const ref = extractBlueskyPostRef(url);
      return derived(ref && blueskyTargetFromRef(ref));
    }
    case "mastodon": {
      const ref = extractMastodonStatusRef(url);
      return derived(ref && mastodonTargetFromRef(ref));
    }
    case "minds": {
      const ref = extractMindsPostRef(url);
      return derived(ref && mindsTargetFromRef(ref));
    }
    case "truthsocial": {
      const ref = extractTruthSocialPostRef(url);
      return derived(ref && truthsocialTargetFromRef(ref));
    }
    case "tumblr": {
      const ref = extractTumblrPostRef(url);
      return derived(ref && tumblrTargetFromRef(ref));
    }
    case "wonderful": {
      const ref = extractWonderfulPostRef(url);
      return derived(ref && wonderfulTargetFromRef(ref));
    }
    case "steam": {
      const ref = extractSteamAppRef(url);
      return derived(ref && steamTargetFromRef(ref));
    }
    case "amazon": {
      const path = amazonPathname(url);
      const asin = path ? asinFromPathname(path) : null;
      // The canonical .com host, not the URL's own: only the id is contractual.
      return derived(asin ? amazonTargetFromAsin(asin, "www.amazon.com") : null);
    }
    default:
      return null;
  }
}
