// SPDX-License-Identifier: GPL-3.0-or-later
import type { TargetRef } from "../shared/adapter";
import { queryAll } from "../shared/dom-query";
import { type Binding, defineSiteAdapter } from "./framework";
import { urlChangeRescan } from "./observer-plugins";
import { parseSiteHref } from "./url-target";

const POST_SELECTORS = ['[id^="timeline_thread_"]'];
const POST_LINK_SELECTORS = ['a[href*="/post/thread_"]'];

const POST_PATH_RE = /^\/([^/]+)\/post\/(thread_[a-z0-9]{24})\/?$/;

type NativeAction = "like" | "dislike";
const ACTION_EMOJI: Record<NativeAction, string> = { like: "👍", dislike: "👎" };
const MENU_POLL_MS = 100;
const MENU_TIMEOUT_MS = 3_000;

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
  resolveBinding: (_post, _ctx, { replyButton, reactions }) => {
    const binding: Binding = { anchor: replyButton, position: "after" };
    // Signed in only.
    const menuButton = reactions.querySelector<HTMLElement>(':scope > button[aria-haspopup="menu"]');
    if (!menuButton) return binding;
    binding.nativeElement = menuButton;
    binding.nativeVote = {
      like: menuButton,
      dislike: menuButton,
      likePressed: () => readOwnReaction(reactions, "like"),
      dislikePressed: () => readOwnReaction(reactions, "dislike"),
      choose: (action, pressed) => setOwnReaction(reactions, menuButton, action, pressed),
    };
    return binding;
  },
  observer: {
    attributeFilter: ["href", "id"],
    navKey: "pathname",
    navAlwaysTrigger: true,
    plugins: [urlChangeRescan()],
  },
});

// The row is Reply, the reactions, Bookmark. The reactions are the one part that is not a
// button: a box with the site's own emoji menu first, then a chip per emoji already used.
function findActionRow(post: HTMLElement): { replyButton: HTMLElement; reactions: HTMLElement } | null {
  const reactions = post.querySelector<HTMLElement>("button + div:has(+ button)");
  const replyButton = reactions?.previousElementSibling;
  return reactions && replyButton instanceof HTMLElement ? { replyButton, reactions } : null;
}

function findChip(reactions: HTMLElement, action: NativeAction): HTMLButtonElement | null {
  return Array.from(reactions.querySelectorAll<HTMLButtonElement>(":scope > button")).find((chip) => chip.firstElementChild?.textContent === ACTION_EMOJI[action]) ?? null;
}

// No chip means nobody used that emoji, unless the row ran out of room and folded the rest
// into a "3+" button.
function readOwnReaction(reactions: HTMLElement, action: NativeAction): boolean | null {
  const chip = findChip(reactions, action);
  if (chip) return ownReactionFromClasses(chip.className);
  const folded = Array.from(reactions.children).some((child) => /^\d+\+$/.test(child.textContent ?? ""));
  return folded ? null : false;
}

export function ownReactionFromClasses(className: string): boolean | null {
  const classes = className.split(/\s+/);
  if (classes.includes("text-primary")) return true;
  return classes.includes("text-muted-foreground") ? false : null;
}

// A chip toggles on a click. With no chip yet, the emoji is picked from the menu, which opens
// on pointerdown alone and keeps its entries disabled while an earlier pick is being saved.
async function setOwnReaction(reactions: HTMLElement, menuButton: HTMLElement, action: NativeAction, pressed: boolean): Promise<boolean> {
  const chip = findChip(reactions, action);
  if (chip && !chip.disabled) {
    const own = ownReactionFromClasses(chip.className);
    if (own === null) return false;
    if (own !== pressed) chip.click();
    return true;
  }
  menuButton.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
  for (let waited = 0; waited < MENU_TIMEOUT_MS; waited += MENU_POLL_MS) {
    await new Promise((resolve) => setTimeout(resolve, MENU_POLL_MS));
    const entry = findMenuEntry(menuButton, action);
    if (!entry || entry.matches(":disabled, [data-disabled]")) continue;
    if (entry.classList.contains("bg-primary/20") === pressed) break;
    entry.click();
    return true;
  }
  const menu = findMenu(menuButton);
  menu?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  return false;
}

function findMenu(menuButton: HTMLElement): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[role="menu"][aria-labelledby="${CSS.escape(menuButton.id)}"]`);
}

function findMenuEntry(menuButton: HTMLElement, action: NativeAction): HTMLElement | null {
  const entries = findMenu(menuButton)?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [];
  return Array.from(entries).find((entry) => entry.firstElementChild?.textContent === ACTION_EMOJI[action]) ?? null;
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
