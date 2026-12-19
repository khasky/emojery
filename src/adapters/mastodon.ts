// SPDX-License-Identifier: GPL-3.0-or-later
import type { TargetRef } from "../shared/adapter";
import { queryAll } from "../shared/dom-query";
import { defineSiteAdapter } from "./framework";
import { urlChangeRescan } from "./observer-plugins";
import { parseSiteHref } from "./url-target";

const STATUS_SELECTOR = "article[data-id]";
const FOOTER_SELECTORS = ["article[data-id] footer"];
// The heart carries the like animation's class; its label is localized.
const LIKE_ICON_SELECTOR = 'svg[class*="like_burst" i]';
const DATE_LINK_SELECTOR = "header a[href]:has(> time)";

const STATUS_PATH_RE = /^\/(?:deck\/)?@([A-Za-z0-9_.-]+(?:@[A-Za-z0-9.-]+)?)\/([1-9]\d{0,19})\/?$/;
const STATUS_ID_PATH_RE = /^\/(?:users\/[A-Za-z0-9_.-]+\/)?statuses\/([1-9]\d{0,19})\/?$/;

const mastodonAdapter = defineSiteAdapter({
  site: "mastodon",
  findCandidates: ({ root }) => queryAll<HTMLElement>(root, FOOTER_SELECTORS),
  resolveRow: (footer) => {
    const status = footer.closest<HTMLElement>(STATUS_SELECTOR);
    const likeButton = footer.querySelector(LIKE_ICON_SELECTOR)?.closest("button");
    if (!status || !likeButton) return null;
    const dateLink = findDateLink(status);
    return dateLink && !isLimitedAudience(dateLink) ? { dateLink, likeButton } : null;
  },
  resolveTarget: (_footer, ctx, { dateLink }) => {
    const own = extractMastodonStatusRef(dateLink.getAttribute("href"));
    const page = ctx.memo(ctx.root, () => extractMastodonStatusRef(location.href));
    // A conversation page lists the replies and parents too; only the opened post mounts.
    if (!own || (page && page.statusId !== own.statusId)) return null;
    return mastodonTargetFromRef(own);
  },
  resolveBinding: (_footer, _ctx, { likeButton }) => ({ anchor: likeButton, position: "before", nativeElement: likeButton, nativeVote: { like: likeButton } }),
  observer: {
    attributeFilter: ["href", "data-id"],
    navKey: "pathname",
    navAlwaysTrigger: true,
    plugins: [urlChangeRescan()],
  },
});

// A quoted post sits inside the status as a card of its own, date link included.
function findDateLink(status: HTMLElement): HTMLAnchorElement | null {
  return queryAll<HTMLAnchorElement>(status, [DATE_LINK_SELECTOR]).find((link) => link.closest(STATUS_SELECTOR) === status) ?? null;
}

// A followers-only or direct post names its audience in words around the author ("X to
// Followers"), the only bare text in that line - every other part sits in an element. No
// anonymous visitor can open such a post.
function isLimitedAudience(dateLink: HTMLElement): boolean {
  return Array.from(dateLink.parentElement?.childNodes ?? []).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
}

interface MastodonStatusRef {
  statusId: string;
  account?: string;
}

// The numeric id is the server's own, for local and remote posts alike, so the account in
// front of it is only decoration.
export function extractMastodonStatusRef(href: string | null): MastodonStatusRef | null {
  return parseSiteHref(href, "mastodon", (url) => {
    const named = url.pathname.match(STATUS_PATH_RE);
    if (named?.[1] && named[2]) return { statusId: named[2], account: named[1] };
    const bare = url.pathname.match(STATUS_ID_PATH_RE)?.[1];
    return bare ? { statusId: bare } : null;
  });
}

export function mastodonTargetFromRef(ref: MastodonStatusRef): TargetRef {
  const path = ref.account ? `@${ref.account}/${ref.statusId}` : `statuses/${ref.statusId}`;
  return { site: "mastodon", targetId: ref.statusId, url: `https://mastodon.social/${path}` };
}

export default mastodonAdapter;
