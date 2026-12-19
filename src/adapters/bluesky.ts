// SPDX-License-Identifier: GPL-3.0-or-later
import type { TargetRef } from "../shared/adapter";
import { queryAll } from "../shared/dom-query";
import { defineSiteAdapter } from "./framework";
import { urlChangeRescan } from "./observer-plugins";
import { firstAncestor, slotOrSelf } from "./runtime";
import { parseSiteHref } from "./url-target";

const LIKE_BUTTON_SELECTORS = ['[data-testid="likeBtn"]'];
const REPLY_BUTTON_SELECTOR = '[data-testid="replyBtn"]';
const POST_LINK_SELECTORS = ['a[href*="/post/"]'];
// A feed row and a thread row; both test ids end in the author's handle.
const ITEM_SELECTOR = '[data-testid^="feedItem-by-"], [data-testid^="postThreadItem-by-"]';
const ITEM_HANDLE_RE = /^(?:feedItem|postThreadItem)-by-(.+)$/;
const ROW_WALK_DEPTH = 6;

const HANDLE_RE = /^(?=.{4,240}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const POST_PATH_RE = /^\/profile\/([^/]+)\/post\/([2-7a-j][2-7a-z]{12})\/?$/;

const blueskyAdapter = defineSiteAdapter({
  site: "bluesky",
  findCandidates: ({ root }) => queryAll<HTMLElement>(root, LIKE_BUTTON_SELECTORS),
  resolveRow: (likeButton) => {
    const item = likeButton.closest<HTMLElement>(ITEM_SELECTOR);
    const row = item && firstAncestor(likeButton, ROW_WALK_DEPTH, (node) => node.querySelector(REPLY_BUTTON_SELECTOR) !== null, item);
    return item && row ? { item, row } : null;
  },
  resolveTarget: (_likeButton, ctx, { item }) => {
    const own = findOwnPostRef(item);
    const pageKey = ctx.memo(ctx.root, () => postKeyFromPath(location.pathname));
    if (!pageKey) return own && blueskyTargetFromRef(own);
    // On a post page only the focused post mounts. It is the one row without a permalink
    // to itself, so its key comes from the URL - and its handle from the row, because the
    // URL may name the account by its did: instead.
    if (own) return own.postKey === pageKey ? blueskyTargetFromRef(own) : null;
    const handle = itemHandle(item);
    return handle ? blueskyTargetFromRef({ handle, postKey: pageKey }) : null;
  },
  resolveBinding: (likeButton, _ctx, { row }) => {
    const slot = slotOrSelf(likeButton, row);
    return { anchor: slot, position: "after", nativeElement: likeButton, replaceElement: slot, nativeVote: { like: likeButton } };
  },
  observer: {
    attributeFilter: ["href", "data-testid"],
    navKey: "pathname",
    navAlwaysTrigger: true,
    linkPrimeSelectors: POST_LINK_SELECTORS,
    plugins: [urlChangeRescan()],
  },
});

// The row's own permalink. A quoted post is a nested `role="link"` card with a permalink of
// its own, which must never be read as this post's.
function findOwnPostRef(item: HTMLElement): BlueskyPostRef | null {
  for (const link of queryAll<HTMLAnchorElement>(item, POST_LINK_SELECTORS)) {
    const card = link.parentElement?.closest('[role="link"]');
    if (card && card !== item && item.contains(card)) continue;
    const ref = extractBlueskyPostRef(link.getAttribute("href"));
    if (ref) return ref;
  }
  return null;
}

function itemHandle(item: HTMLElement): string | null {
  const handle = item.dataset.testid?.match(ITEM_HANDLE_RE)?.[1]?.toLowerCase();
  return handle && HANDLE_RE.test(handle) ? handle : null;
}

function postKeyFromPath(pathname: string): string | null {
  return pathname.match(POST_PATH_RE)?.[2] ?? null;
}

interface BlueskyPostRef {
  handle: string;
  postKey: string;
}

// A post key is unique inside one account only, so the identity is handle + key. The same
// post under `/profile/did:plc:.../` yields nothing here: a URL cannot name its handle.
export function extractBlueskyPostRef(href: string | null): BlueskyPostRef | null {
  return parseSiteHref(href, "bluesky", (url) => {
    const match = url.pathname.match(POST_PATH_RE);
    const handle = match?.[1]?.toLowerCase();
    const postKey = match?.[2];
    return handle && postKey && HANDLE_RE.test(handle) ? { handle, postKey } : null;
  });
}

export function blueskyTargetFromRef(ref: BlueskyPostRef): TargetRef {
  return { site: "bluesky", targetId: `${ref.handle}/${ref.postKey}`, url: `https://bsky.app/profile/${ref.handle}/post/${ref.postKey}` };
}

export default blueskyAdapter;
