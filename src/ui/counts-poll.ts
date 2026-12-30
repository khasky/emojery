// SPDX-License-Identifier: GPL-3.0-or-later
import type { TargetRef } from "../shared/adapter";
import { READ_CACHE_TTL_MS } from "../shared/config";
import { POLL_BATCH_MAX } from "../shared/messages";
import type { AggregateCounts, TargetCounts } from "../shared/reactions";
import { targetKey } from "../shared/storage";
import { logContentError } from "./debug";
import { sendMessage } from "./messaging";

const ACTIVE_MS = 30_000;
const IDLE_MS = 60_000;

interface Entry {
  host: HTMLElement;
  target: TargetRef;
  paint: (value: TargetCounts) => void;
  previous: AggregateCounts | undefined;
  last: number;
  due: number;
  revision: number;
  resume: boolean;
}

const watched = new Map<HTMLElement, Entry>();
const visible = new Set<Entry>();
let observer: IntersectionObserver | undefined;
let timer: number | undefined;
let running = false;

function schedule(): void {
  window.clearTimeout(timer);
  if (running || document.hidden || !visible.size) return;
  let next = Infinity;
  for (const entry of visible) {
    if (!entry.host.isConnected) visible.delete(entry);
    else next = Math.min(next, entry.due);
  }
  if (!visible.size) return;
  timer = window.setTimeout(() => void poll(), Math.max(0, next - Date.now()));
}

function visibilityChanged(): void {
  const now = Date.now();
  for (const entry of visible) {
    if (document.hidden) entry.revision++;
    else if (now - entry.last >= READ_CACHE_TTL_MS) {
      entry.resume = true;
      entry.due = now;
    }
  }
  schedule();
}

function intersections(entries: IntersectionObserverEntry[]): void {
  for (const change of entries) {
    const entry = watched.get(change.target as HTMLElement);
    if (!entry) continue;
    if (change.isIntersecting && change.intersectionRect.width > 0 && change.intersectionRect.height > 0) visible.add(entry);
    else {
      visible.delete(entry);
      entry.revision++;
    }
  }
  schedule();
}

export function watchCounts(host: HTMLElement, target: TargetRef, initial: AggregateCounts, paint: Entry["paint"]): () => void {
  const now = Date.now();
  const entry: Entry = { host, target, paint, previous: initial, last: now, due: now + ACTIVE_MS, revision: 0, resume: false };
  watched.set(host, entry);
  if (!observer) {
    observer = new IntersectionObserver(intersections);
    document.addEventListener("visibilitychange", visibilityChanged);
  }
  observer.observe(host);
  return () => {
    observer?.unobserve(host);
    watched.delete(host);
    visible.delete(entry);
    if (!watched.size) {
      observer?.disconnect();
      observer = undefined;
      document.removeEventListener("visibilitychange", visibilityChanged);
    }
    schedule();
  };
}

// A newer click, cross-tab delta or auth refresh wins over an in-flight read.
export function countsChanged(host: HTMLElement, value?: AggregateCounts): void {
  const entry = watched.get(host);
  if (!entry) return;
  entry.revision++;
  entry.previous = value;
  entry.last = Date.now();
  entry.due = Math.min(entry.due, entry.last + ACTIVE_MS);
  schedule();
}

async function poll(): Promise<void> {
  if (document.hidden || running) return;
  running = true;
  try {
    // Group cards mounted during the same feed render without one timer per card.
    const until = Date.now() + 500;
    const due = [...visible].filter((entry) => entry.due <= until);
    for (let i = 0; i < due.length && !document.hidden; i += POLL_BATCH_MAX) {
      const batch = due.slice(i, i + POLL_BATCH_MAX).filter((entry) => {
        if (!visible.has(entry) || !entry.host.isConnected) return false;
        if (getComputedStyle(entry.host).visibility === "visible") return true;
        entry.due = Date.now() + ACTIVE_MS;
        return false;
      });
      if (!batch.length) continue;
      const started = Date.now();
      const revisions = batch.map((entry) => entry.revision);
      const resume = batch.some((entry) => entry.resume);
      for (const entry of batch) {
        entry.last = started;
        entry.due = started + IDLE_MS;
        entry.resume = false;
      }
      const result = await sendMessage({ type: "pollCounts", targets: batch.map((entry) => entry.target), resume }).catch((error: unknown) => logContentError("pollCounts", error));
      if (result?.type !== "counts") continue;
      for (const [index, entry] of batch.entries()) {
        if (!visible.has(entry) || !entry.host.isConnected || revisions[index] !== entry.revision) continue;
        const value = result.data[targetKey(entry.target)];
        if (!value) continue;
        const changed = entry.previous?.total !== value.total || JSON.stringify(entry.previous.counts) !== JSON.stringify(value.counts);
        if (changed) entry.due = started + ACTIVE_MS;
        entry.previous = value;
        if (changed || value.myReaction !== undefined) entry.paint(value);
      }
    }
  } finally {
    running = false;
    schedule();
  }
}
