// SPDX-License-Identifier: GPL-3.0-or-later
import type { TargetRef } from "../shared/adapter";
import { queryAll } from "../shared/dom-query";
import { defineSiteAdapter } from "./framework";
import { urlChangeRescan } from "./observer-plugins";
import { closestWithin, slotOrSelf } from "./runtime";
import { parseSiteHref } from "./url-target";

const POST_SELECTOR = "[data-id]";
const FOOTER_SELECTORS = ["[data-id] article footer"];
const ROW_WALK_DEPTH = 4;

// First path segments that are the site's own, not a blog name.
const RESERVED_SEGMENTS = new Set(["blog", "communities", "dashboard", "docs", "explore", "help", "likes", "new", "post", "search", "settings", "tagged"]);
const POST_PATH_RE = /^\/([A-Za-z0-9-]{1,32})\/([1-9]\d{0,19})(?:\/[^/]*)?\/?$/;

const tumblrAdapter = defineSiteAdapter({
  site: "tumblr",
  findCandidates: ({ root }) => queryAll<HTMLElement>(root, FOOTER_SELECTORS),
  resolveRow: findActionRow,
  resolveTarget: (footer, ctx) => {
    const post = footer.closest<HTMLElement>(POST_SELECTOR);
    const postId = post?.dataset.id;
    if (!post || !postId) return null;
    // A post page goes on with more of the blog; only the opened post mounts. It has no
    // link to itself, so the page's own URL names it.
    const page = ctx.memo(ctx.root, () => extractTumblrPostRef(location.href));
    if (page) return page.postId === postId ? tumblrTargetFromRef(page) : null;
    // A reblog shows the original's permalink too, so a link counts only when it names
    // the row's own id.
    for (const link of queryAll<HTMLAnchorElement>(post, [`a[href*="/${CSS.escape(postId)}"]`])) {
      const ref = extractTumblrPostRef(link.getAttribute("href"));
      if (ref?.postId === postId) return tumblrTargetFromRef(ref);
    }
    return null;
  },
  // Inside the Like cell: the row is a three-column grid, so a fourth child would wrap onto
  // a line of its own. The cell itself stacks its children; the flex line is one level in.
  resolveBinding: (_footer, _ctx, { likeButton, likeSlot }) => {
    const line = slotOrSelf(likeButton, likeSlot);
    const like = slotOrSelf(likeButton, line);
    return { anchor: like, position: "after", nativeElement: likeButton, replaceElement: like };
  },
  observer: {
    attributeFilter: ["href", "data-id"],
    navKey: "pathname",
    navAlwaysTrigger: true,
    plugins: [urlChangeRescan()],
  },
});

// Class names are hashed and labels are localized, so the row is read by its order: the
// footer's first group is Comment, Reblog, Like.
function findActionRow(footer: HTMLElement): { likeButton: HTMLElement; likeSlot: HTMLElement } | null {
  const first = footer.querySelector<HTMLElement>("button");
  const row = first && (first.parentElement?.childElementCount === 1 ? closestWithin(first, ":has(> :nth-child(3))", ROW_WALK_DEPTH) : first.parentElement);
  const likeSlot = row?.children[2];
  if (!row || !footer.contains(row) || !(likeSlot instanceof HTMLElement)) return null;
  const likeButton = likeSlot.matches("button") ? likeSlot : likeSlot.querySelector<HTMLElement>("button");
  return likeButton ? { likeButton, likeSlot } : null;
}

interface TumblrPostRef {
  blog: string;
  postId: string;
}

// Post ids are unique across the whole site; the blog name only builds the URL.
export function extractTumblrPostRef(href: string | null): TumblrPostRef | null {
  return parseSiteHref(href, "tumblr", (url) => {
    const match = url.pathname.match(POST_PATH_RE);
    const blog = match?.[1]?.toLowerCase();
    const postId = match?.[2];
    return blog && postId && !RESERVED_SEGMENTS.has(blog) ? { blog, postId } : null;
  });
}

export function tumblrTargetFromRef(ref: TumblrPostRef): TargetRef {
  return { site: "tumblr", targetId: ref.postId, url: `https://www.tumblr.com/${ref.blog}/${ref.postId}` };
}

export default tumblrAdapter;
