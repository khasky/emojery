// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RuntimeResponse } from "../shared/messages";
import { countsChanged, watchCounts } from "./counts-poll";
import { sendMessage } from "./messaging";

vi.mock("./messaging", () => ({ sendMessage: vi.fn() }));
const send = vi.mocked(sendMessage);
const initial = { counts: { "🔥": 1 }, total: 1, loaded: 1, hasMore: false };
const updated = { ...initial, total: 3, counts: { "🔥": 1, "👍": 2 }, loaded: 2 };
const reply: RuntimeResponse = { type: "counts", data: { "x:1": updated } };
const cleanup = new Set<() => void>();
let intersect: (entries: Partial<IntersectionObserverEntry>[]) => void;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: typeof intersect) {
        intersect = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  send.mockReset().mockResolvedValue(reply);
});

afterEach(() => {
  for (const stop of cleanup) stop();
  cleanup.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function mount(id = "1") {
  const host = document.body.appendChild(document.createElement("div"));
  const paint = vi.fn();
  const stop = watchCounts(host, { site: "x", targetId: id, url: `https://x.com/i/status/${id}` }, initial, paint);
  const dispose = () => {
    stop();
    host.remove();
    cleanup.delete(dispose);
  };
  cleanup.add(dispose);
  const show = (isIntersecting: boolean) => intersect([{ target: host, isIntersecting, intersectionRect: new DOMRect(0, 0, 10, 10) }]);
  show(true);
  return { host, paint, dispose, show };
}

const advance = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

it("updates after 30 seconds, backs off to 60 when unchanged and notices emoji-only changes", async () => {
  const { paint } = mount();
  await advance(29);
  expect(send).not.toHaveBeenCalled();
  await advance(1);
  expect(paint).toHaveBeenCalledWith(updated);
  await advance(30);
  expect(send).toHaveBeenCalledTimes(2);
  expect(paint).toHaveBeenCalledTimes(1);
  await advance(59);
  expect(send).toHaveBeenCalledTimes(2);
  const swapped = { ...updated, counts: { "👍": 1, "🔥": 2 } };
  send.mockResolvedValueOnce({ type: "counts", data: { "x:1": swapped } });
  await advance(1);
  expect(paint).toHaveBeenLastCalledWith(swapped);
  await advance(30);
  expect(send).toHaveBeenCalledTimes(4);
});

it("groups only visible targets, splits at the server cap, and stops on teardown", async () => {
  const cards = Array.from({ length: 16 }, (_, i) => mount(String(i + 1)));
  cards[13]!.show(false);
  cards[14]!.host.remove();
  cards[15]!.host.style.visibility = "hidden";
  await advance(30);
  const batches = send.mock.calls.map(([m]) => (m.type === "pollCounts" ? m.targets.map((t) => t.targetId) : []));
  expect(batches).toEqual([Array.from({ length: 12 }, (_, i) => String(i + 1)), ["13"]]);
  for (const card of cards) card.dispose();
  await advance(120);
  expect(send).toHaveBeenCalledTimes(2);
});

it("pauses hidden tabs and immediately reconciles stale visible entries on return", async () => {
  const { paint } = mount();
  const hidden = vi.spyOn(document, "hidden", "get");
  hidden.mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  await advance(90);
  expect(send).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  await advance(0);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ resume: true }));
  expect(paint).toHaveBeenCalledWith(updated);
});

it("never overlaps reads or overwrites a newer click or replacement mount", async () => {
  let resolve!: (reply: RuntimeResponse) => void;
  send.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const card = mount();
  const second = mount("2");
  await advance(91);
  expect(send).toHaveBeenCalledTimes(1);
  countsChanged(card.host);
  second.dispose();
  const replacement = mount("2");
  resolve({ type: "counts", data: { "x:1": updated, "x:2": updated } });
  await Promise.resolve();
  await Promise.resolve();
  expect(card.paint).not.toHaveBeenCalled();
  expect(second.paint).not.toHaveBeenCalled();
  expect(replacement.paint).not.toHaveBeenCalled();
});

it("retains the displayed value on a failed read and recovers without reloading", async () => {
  send.mockRejectedValueOnce(new Error("offline"));
  const { paint } = mount();
  await advance(30);
  expect(paint).not.toHaveBeenCalled();
  await advance(60);
  expect(paint).toHaveBeenCalledWith(updated);
});
