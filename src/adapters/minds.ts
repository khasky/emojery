// SPDX-License-Identifier: GPL-3.0-or-later
import type { TargetRef } from "../shared/adapter";
import { queryAll } from "../shared/dom-query";
import { defineSiteAdapter } from "./framework";
import { urlChangeRescan } from "./observer-plugins";
import { compactElements, slotOrSelf } from "./runtime";
import { parseSiteHref } from "./url-target";

const ACTION_ROW_SELECTORS = ["m-activity__toolbar .m-activityToolbar__actions"];
const THUMBS_UP_SELECTOR = '[data-ref="data-minds-thumbs-up-button"]';
const THUMBS_DOWN_SELECTOR = '[data-ref="data-minds-thumbs-down-button"]';
const PERMALINK_SELECTOR = 'a.m-activityPermalink__wrapper[href*="/newsfeed/"]';

// The trigger is taller than the row's own icons; without this it would stretch the row and
// push two of them down.
const ROW_WRAPPER = { tagName: "span", style: "margin-block: -4px" };

const POST_PATH_RE = /^\/newsfeed\/([1-9]\d{0,19})\/?$/;

const mindsAdapter = defineSiteAdapter({
  site: "minds",
  findCandidates: ({ root }) => queryAll<HTMLElement>(root, ACTION_ROW_SELECTORS),
  resolveRow: (row) => {
    const up = row.querySelector<HTMLElement>(THUMBS_UP_SELECTOR);
    return up ? { up, down: row.querySelector<HTMLElement>(THUMBS_DOWN_SELECTOR) } : null;
  },
  resolveTarget: (row, ctx) => {
    const own = extractMindsPostRef(row.closest("m-activity")?.querySelector(PERMALINK_SELECTOR)?.getAttribute("href") ?? null);
    const page = ctx.memo(ctx.root, () => extractMindsPostRef(location.href));
    if (!own || (page && page.postId !== own.postId)) return null;
    return mindsTargetFromRef(own);
  },
  resolveBinding: (row, _ctx, { up, down }) => ({
    anchor: slotOrSelf(down ?? up, row),
    position: "after",
    wrapper: ROW_WRAPPER,
    nativeElement: up,
    replaceElement: compactElements(up, down).map((button) => slotOrSelf(button, row)),
    nativeVote: { like: up, likePressed: () => up.classList.contains("selected"), ...(down ? { dislike: down } : {}) },
  }),
  observer: {
    attributeFilter: ["href"],
    navKey: "pathname",
    navAlwaysTrigger: true,
    plugins: [urlChangeRescan()],
  },
});

export function extractMindsPostRef(href: string | null): { postId: string } | null {
  return parseSiteHref(href, "minds", (url) => {
    const postId = url.pathname.match(POST_PATH_RE)?.[1];
    return postId ? { postId } : null;
  });
}

export function mindsTargetFromRef(ref: { postId: string }): TargetRef {
  return { site: "minds", targetId: ref.postId, url: `https://www.minds.com/newsfeed/${ref.postId}` };
}

export default mindsAdapter;
