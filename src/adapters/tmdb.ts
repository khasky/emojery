// SPDX-License-Identifier: GPL-3.0-or-later
import type { TargetRef } from "../shared/adapter";
import { queryAll } from "../shared/dom-query";
import { type Binding, defineSiteAdapter } from "./framework";
import { findFirstAnchor } from "./placement";
import { parseSiteHref, urlTargetResolver } from "./url-target";

// Where the trigger lands, in priority order. The icon row (list / favourite /
// watchlist / trailer) is the one place every title layout shares: a released
// title puts it under the score-and-Vibe row, an unreleased one runs it on from
// the score. So the trigger follows the Watchlist item (Favourite should that
// be missing), just before Play Trailer. A collection header has the score item
// alone; the score row is the last resort should the icon row ever go.
const ICON_ROW_ITEM_SELECTORS = ["ul.auto.actions > li > #watchlist", "ul.auto.actions > li > #favourite"];
const SCORE_ROW_SELECTORS = ["ul.auto.actions > li.chart", ".actions #vibes_label", ".actions #consensus_pill"];

// TMDB's own emoji reactions: the Vibe pill and the reaction strip beside the
// score. These are what the picker stands in for, so "Hide original buttons"
// hides them - the score percentage itself is not a reaction and stays.
const NATIVE_REACTION_SELECTORS = [".actions #vibes_label", ".actions ul.consensus_reaction_items"];

// In the icon row (a `<ul>`) the host is wrapped in the child tag that row expects,
// with the 20px right margin its own items carry; in the score row, the `mr-4`
// rhythm of the row's pills.
const ROW_WRAPPER = { tagName: "div", style: "display:inline-flex;align-items:center;margin-left:16px" };
const LIST_WRAPPER = { tagName: "li", style: "display:inline-flex;align-items:center;margin-right:20px" };

// `/movie/238-the-godfather`, `/tv/1396`, `/collection/531241-...`. The slug is
// decoration TMDB rewrites (a wrong one 301s to the bare id), so only the
// numeric id is the identity.
const TITLE_PATH_RE = /^\/(movie|tv|collection)\/(\d{1,12})(?:-[^/]*)?\/?$/;

const tmdbAdapter = defineSiteAdapter({
  site: "tmdb",
  findCandidates: ({ root }) => {
    const anchor = findFirstAnchor(root, [{ selectors: ICON_ROW_ITEM_SELECTORS, accept: (link) => link.parentElement }, { selectors: SCORE_ROW_SELECTORS }]);
    return anchor ? [anchor] : [];
  },
  resolveTarget: urlTargetResolver({ parse: extractTmdbTitleRef, toTarget: tmdbTargetFromRef }),
  resolveBinding: (anchor, { root }) => {
    const binding: Binding = {
      anchor,
      position: "after",
      wrapper: anchor.parentElement?.tagName === "UL" ? LIST_WRAPPER : ROW_WRAPPER,
    };
    const natives = queryAll<HTMLElement>(root, NATIVE_REACTION_SELECTORS);
    if (natives.length > 0) binding.nativeElement = natives;
    return binding;
  },
  observer: { navKey: "pathname" },
});

export function extractTmdbTitleRef(href: string | null): { titleId: string } | null {
  return parseSiteHref(href, "tmdb", (url) => {
    const match = url.pathname.match(TITLE_PATH_RE);
    const kind = match?.[1];
    const id = match?.[2];
    return kind && id ? { titleId: `${kind}/${id}` } : null;
  });
}

export function tmdbTargetFromRef(ref: { titleId: string }): TargetRef {
  return {
    site: "tmdb",
    targetId: ref.titleId,
    url: `https://www.themoviedb.org/${ref.titleId}`,
  };
}

export default tmdbAdapter;
