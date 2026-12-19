// SPDX-License-Identifier: GPL-3.0-or-later
import type { TargetRef } from "../shared/adapter";
import { defineSiteAdapter } from "./framework";
import { findFirstAnchor } from "./placement";
import { parseSiteHref, urlTargetResolver } from "./url-target";

// The review summary in the game's header column: one or two lines, each a link to the
// reviews.
const REVIEWS_SELECTORS = ["#userReviews"];
const REVIEW_LINE_SELECTOR = ":scope > .user_reviews_summary_row";
const REVIEW_TEXT_SELECTOR = ".summary";
const RELEASE_DATE_SELECTOR = ":scope > .release_date";

// Room the trigger takes with a couple of emoji and a count in it.
const TRIGGER_ROOM_PX = 96;
// Zero height keeps the trigger out of the rows' layout: it hangs at the end of an 18px
// line, centered, and neither the line nor its columns move.
const LINE_END_WRAPPER = { tagName: "div", style: "position: relative; top: 9px; margin-left: auto; display: flex; justify-content: flex-end; align-items: center; height: 0" };

// `/app/<id>/<name>/`, the name optional and ignored. The age gate answers the same path
// under `/agecheck`. A DLC, a demo or a soundtrack is an app with an id of its own.
const APP_PATH_RE = /^\/(?:agecheck\/)?app\/([1-9]\d{0,9})(?:\/[^/]*)?\/?$/;

const steamAdapter = defineSiteAdapter({
  site: "steam",
  findCandidates: ({ root }) => {
    const reviews = findFirstAnchor(root, [{ selectors: REVIEWS_SELECTORS }]);
    return reviews ? [reviews] : [];
  },
  resolveTarget: urlTargetResolver({ parse: extractSteamAppRef, toTarget: steamTargetFromRef }),
  resolveBinding: (reviews) => {
    const lines = Array.from(reviews.querySelectorAll<HTMLElement>(REVIEW_LINE_SELECTOR));
    const firstLine = lines[0];
    if (!firstLine) return null;
    // A long verdict ("Overwhelmingly Positive (399,470)") fills its line; the release date
    // below always leaves room.
    const releaseDate = reviews.parentElement?.querySelector<HTMLElement>(RELEASE_DATE_SELECTOR);
    const fits = lines.every((line) => reviews.getBoundingClientRect().right - textRight(line) >= TRIGGER_ROOM_PX);
    if (fits || !releaseDate) return { anchor: firstLine, position: "before", wrapper: LINE_END_WRAPPER };
    return { anchor: releaseDate, position: "append", wrapper: LINE_END_WRAPPER };
  },
  observer: { navKey: "pathname" },
});

// Where the words end, not their box: the column stretches to the end of the line.
function textRight(line: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(line.querySelector(REVIEW_TEXT_SELECTOR) ?? line);
  return Math.max(...Array.from(range.getClientRects(), (rect) => rect.right), 0);
}

export function extractSteamAppRef(href: string | null): { appId: string } | null {
  return parseSiteHref(href, "steam", (url) => {
    const appId = url.pathname.match(APP_PATH_RE)?.[1];
    return appId ? { appId } : null;
  });
}

export function steamTargetFromRef(ref: { appId: string }): TargetRef {
  return { site: "steam", targetId: ref.appId, url: `https://store.steampowered.com/app/${ref.appId}/` };
}

export default steamAdapter;
