// SPDX-License-Identifier: GPL-3.0-or-later
import type { TargetRef } from "../shared/adapter";
import { queryAll } from "../shared/dom-query";
import { defineSiteAdapter } from "./framework";
import { urlChangeRescan } from "./observer-plugins";
import { slotOrSelf } from "./runtime";
import { parseSiteHref } from "./url-target";

const ACTION_ROW_SELECTORS = ['[data-testid="status-action-bar"]'];
const STATUS_SELECTOR = '[id^="status-"]';
// The site ships in English only, so the label is a stable handle.
// A group may turn on voting, and Upvote then stands where Like does.
const LIKE_BUTTON_SELECTOR = 'button[aria-label="Like"], button[aria-label="Upvote"]';
const DATE_LINK_SELECTOR = "a[href]:has(time)";

const POST_PATH_RE = /^\/@([A-Za-z0-9_.-]+)\/(?:posts\/)?([1-9]\d{0,19})\/?$/;
const GROUP_POST_PATH_RE = /^\/group\/[^/]+\/posts\/([1-9]\d{0,19})\/?$/;

const truthsocialAdapter = defineSiteAdapter({
  site: "truthsocial",
  findCandidates: ({ root }) => queryAll<HTMLElement>(root, ACTION_ROW_SELECTORS),
  resolveRow: (row) => {
    const status = row.closest<HTMLElement>(STATUS_SELECTOR);
    const likeButton = row.querySelector<HTMLElement>(LIKE_BUTTON_SELECTOR);
    return status && likeButton ? { status, likeButton } : null;
  },
  resolveTarget: (_row, ctx, { status }) => {
    const page = ctx.memo(ctx.root, () => extractTruthSocialPostRef(location.href));
    const own = ownPostRef(status);
    if (!own) return null;
    if (!page) return truthsocialTargetFromRef(own);
    // The thread page lists replies too; only the opened post mounts, under the page's own URL.
    return page.postId === own.postId ? truthsocialTargetFromRef(page) : null;
  },
  resolveBinding: (row, _ctx, { likeButton }) => {
    const slot = slotOrSelf(likeButton, row);
    return { anchor: slot, position: "after", nativeElement: likeButton, replaceElement: slot, nativeVote: { like: likeButton, likePressed: () => likePressedFromClasses(likeButton.className) } };
  },
  observer: {
    attributeFilter: ["href", "id"],
    navKey: "pathname",
    navAlwaysTrigger: true,
    plugins: [urlChangeRescan()],
  },
});

// The button's label and role never change, only its color: the accent is applied outright
// once pressed and on hover before that. Neither class means the page was restyled.
export function likePressedFromClasses(className: string): boolean | null {
  const classes = className.split(/\s+/);
  if (classes.includes("text-secondary-500")) return true;
  return classes.includes("hover:text-secondary-500") ? false : null;
}

// The row element names its own post; the date link adds the author for the URL. A quoted
// post has a date link too, so a link counts only when it agrees with the row.
function ownPostRef(status: HTMLElement): TruthSocialPostRef | null {
  const postId = status.id.match(/^status-([1-9]\d{0,19})$/)?.[1];
  if (!postId) return null;
  for (const link of queryAll<HTMLAnchorElement>(status, [DATE_LINK_SELECTOR])) {
    const ref = extractTruthSocialPostRef(link.getAttribute("href"));
    if (ref?.postId === postId) return ref;
  }
  return { postId };
}

interface TruthSocialPostRef {
  postId: string;
  handle?: string;
}

export function extractTruthSocialPostRef(href: string | null): TruthSocialPostRef | null {
  return parseSiteHref(href, "truthsocial", (url) => {
    const named = url.pathname.match(POST_PATH_RE);
    if (named?.[1] && named[2]) return { postId: named[2], handle: named[1] };
    const inGroup = url.pathname.match(GROUP_POST_PATH_RE)?.[1];
    return inGroup ? { postId: inGroup } : null;
  });
}

// The site opens a post by its id whatever handle stands in front, `i` included.
export function truthsocialTargetFromRef(ref: TruthSocialPostRef): TargetRef {
  return { site: "truthsocial", targetId: ref.postId, url: `https://truthsocial.com/@${ref.handle ?? "i"}/posts/${ref.postId}` };
}

export default truthsocialAdapter;
