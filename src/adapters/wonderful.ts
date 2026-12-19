// SPDX-License-Identifier: GPL-3.0-or-later
import type { TargetRef } from "../shared/adapter";
import { queryAll } from "../shared/dom-query";
import { defineSiteAdapter } from "./framework";
import { urlChangeRescan } from "./observer-plugins";
import { parseSiteHref } from "./url-target";

const POST_SELECTORS = ['[id^="timeline_thread_"]'];
const POST_LINK_SELECTORS = ['a[href*="/post/thread_"]'];

const POST_PATH_RE = /^\/([^/]+)\/post\/(thread_[a-z0-9]{24})\/?$/;

const wonderfulAdapter = defineSiteAdapter({
  site: "wonderful",
  findCandidates: ({ root }) => queryAll<HTMLElement>(root, POST_SELECTORS),
  resolveRow: findActionRow,
  resolveTarget: (post, ctx) => {
    const postId = post.id.replace(/^timeline_/, "");
    const page = ctx.memo(ctx.root, () => extractWonderfulPostRef(location.href));
    if (page) return page.postId === postId ? wonderfulTargetFromRef(page) : null;
    for (const link of queryAll<HTMLAnchorElement>(post, POST_LINK_SELECTORS)) {
      const ref = extractWonderfulPostRef(link.getAttribute("href"));
      if (ref?.postId === postId) return wonderfulTargetFromRef(ref);
    }
    return null;
  },
  resolveBinding: (_post, _ctx, { replyButton }) => ({ anchor: replyButton, position: "after", nativeElement: replyButton }),
  observer: {
    attributeFilter: ["href", "id"],
    navKey: "pathname",
    navAlwaysTrigger: true,
    plugins: [urlChangeRescan()],
  },
});

// The row is Reply, the reactions, Bookmark. The reactions are the one part that is not a
// button: that box stretches, and signed in it opens with the site's own emoji button.
function findActionRow(post: HTMLElement): { replyButton: HTMLElement } | null {
  const reactions = post.querySelector("button + div:has(+ button)");
  const replyButton = reactions?.previousElementSibling;
  return replyButton instanceof HTMLElement ? { replyButton } : null;
}

interface WonderfulPostRef {
  author: string;
  postId: string;
}

export function extractWonderfulPostRef(href: string | null): WonderfulPostRef | null {
  return parseSiteHref(href, "wonderful", (url) => {
    const match = url.pathname.match(POST_PATH_RE);
    const author = match?.[1];
    const postId = match?.[2];
    return author && postId ? { author, postId } : null;
  });
}

// The author is a parameter rather than part of the id: the site needs it to serve the page.
export function wonderfulTargetFromRef(ref: WonderfulPostRef): TargetRef {
  return { site: "wonderful", targetId: ref.postId, url: `https://wonderful.dev/${ref.author}/post/${ref.postId}` };
}

export default wonderfulAdapter;
