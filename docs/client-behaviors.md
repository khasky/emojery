# Client behaviors

Design notes for a few non-obvious behaviors of the extension. The code keeps only short comments; the rationale lives here.

## Durable own-reaction store

`shared/target-store.ts` — key `own_reactions_v2`, one entry per target and account.

"Did I react on this target, and with what" is a local fact the client knows the instant the user clicks, and it is kept in a durable map of its own rather than inside the counts cache, whose entries expire after `READ_CACHE_TTL_MS`. Tying it to that cache makes the trigger's own-reaction state expire with the aggregate: a re-mount past the TTL falls back to the server's `/v2/mine` echo, and an echo that momentarily comes back empty reads as "your reaction was deleted".

The durable map (no TTL) records the user's own reaction independently of the aggregate counts, so re-mounts and cache expiry can't lose it. It mirrors the intent of the durable IndexedDB vote queue, which guarantees the vote reaches the server. Reconciliation: a definite server reaction wins in the overlay; the store only fills a `null`. Writes go through `applyOptimisticReaction` (`shared/counts-cache.ts`); `loadInitial` (`ui/mount-counts.ts`) overlays the store when signed in. A queued vote the server rejects rolls the entry back to its previous reaction (`background/api.ts`), and the account's entries are cleared with the rest of its local data once the account is deleted (`background/identity.ts`).

## Persisted per-site trigger shape

`ui/mount-style-memory.ts` — key `site_style_v1:<site>`, 24-hour TTL; seeded by `preloadSiteStyle` at content-script start (`ui/content-entry.ts`).

Some sites hydrate their action-row controls a beat after the trigger mounts (Reddit's `shreddit` vote button is the clearest case). The scheduled re-blend then races that hydration: it may catch the final pill shape or an un-hydrated near-square box, so the trigger border would flip oval↔rectangular between refreshes. The "known-good" surface is persisted per site, and `preferRememberedRadius` never downgrades a remembered rounded radius to a squarer transient read.

## Mutation self-suppression

`adapters/scan-observer.ts` — `isOnlyOwnMutations`.

Each trigger mount is a `childList` mutation on the action row. Without a guard that would schedule another scan — a self-amplifying loop that piles onto whatever the page (or an ad blocker mutating the DOM continuously as it hides ads) is already doing, delaying the trigger on a busy feed. A mutation batch made up solely of the extension's own host nodes is ignored; any batch that touches a page node still triggers, so new posts are never missed.

## Shared-key surface moves (watch ↔ reel)

`adapters/facebook.ts` + `ui/mount.ts` `reblendMovedHostIfFormChanged`.

`/watch/?v=<id>` and `/reel/<id>` are the same object, so they resolve to one target key. On a client-side navigation between them the mount registry reuses (moves) the existing host instead of mounting a fresh one. Because the reel viewer's trigger form (round icon-column) differs from the watch row's (horizontal), the move path re-blends the host when the form changes, and `applyActionLayout` clears the icon-column attribute when a placement is not a rail.

## Crowded action rows

`ui/native-compact.ts` — `compactNativeCountsOnOverflow`, called from `ui/mount.ts` and `ui/mount-reblend.ts`.

An action row that was exactly wide enough before the trigger went in is not wide enough after. Logged-out Facebook is the loudest case - each action is a full-width text CTA in a `flex: 1 1 0` slot, so the label spills over the trigger - but the same thing happens anywhere a native control carries a long count or label.

This is not handled per adapter. The mount measures the row after inserting the host; if it overflows, it shortens the native counts and quoted labels instead of the trigger. Attribution is the load-bearing part: the probe re-measures with the host taken out of flow (`position: absolute`, not `display: none`, which would restart the host's own animations), and compacts only when the overflow goes away without it. Some Threads cards report a constant ancestor overflow with no trigger present at all, and compacting on that would repaint random posts as "2.6K" beside neighbors still reading "24 540".

## Threads quote nesting

`adapters/threads.ts` — `dropNestedQuotedButtons`.

Threads wraps every post — and every quoted/reposted post embedded inside another — in its own `data-pressable-container`. The picker must mount only on the top-level post. A candidate whose pressable is strictly contained in another candidate's pressable is an embedded quote and is dropped. This keys only on pressable-container nesting, never on reading a localized Like label.

## Responsive fallback placement

`shared/adapter.ts` — `PickerInsertionPoint.fallback`; `ui/mount-placement.ts` — `resolveResponsivePlacement`, `isFallbackPlacement`, `placementModeChanged`.

A site can hide the container the trigger mounts into at some viewport widths purely in CSS — GitHub gives `ul.pagehead-actions` a `d-none` class below a width breakpoint, so on a narrow window the trigger would mount into a `display:none` bar and vanish. A placement can therefore declare a `fallback`: an alternate anchor/position used only while the primary anchor is not rendered (no client rects). `resolveResponsivePlacement` picks primary vs. fallback by that visibility each scan; because the primary and fallback differ in wrapper and anchor context, crossing between them re-mounts (recorded on the host via the placement attribute) rather than moving a wrapped node into a foreign context.

A pure CSS breakpoint flip mutates no DOM node and fires no event the scan's MutationObserver sees, so an adapter that wants to follow one lists `resize` among its `triggerEvents` (`adapters/github.ts`) and the debounced scan re-runs, moving the trigger between the two placements as the bar is shown or hidden. GitHub's fallback sits just after the repo name in the always-visible header. The mechanism is generic: an adapter adds a `fallback` in `resolveBinding` and `resize` to its trigger events, with no mount-core changes.

## Instagram client-side navigation

`adapters/observer-plugins.ts` — `urlChangeRescan`; `adapters/instagram.ts`.

Instagram is a `pushState` SPA: opening a post from a feed/profile, returning to the feed, and advancing the reel viewer all change the URL with no `popstate`, and the new surface can settle without a DOM mutation the scan observer would catch — so the picker would go missing after such a navigation. `urlChangeRescan` polls `location.pathname` (so a post's `?img_index=` image swipe is ignored) and re-scans at a few settle delays on every change; the Instagram observer uses it ungated across all navigation.

The reel viewer needs one extra guard. It keeps several reels in the DOM at once, and every one resolves to the single URL-derived target, so only the active reel's vertical rail may mount. When the active-rail detection returns nothing for a non-active reel, the candidate must yield no binding: otherwise the horizontal action-row fallback latches the whole reel *container* (it is wider than tall and contains the action markers) as a "row", claims the shared target on that off-screen container, and dedupes out the real active rail — leaving the picker on the previous reel. On a reel viewer page a null rail result therefore returns null instead of falling through.
