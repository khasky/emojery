// SPDX-License-Identifier: GPL-3.0-or-later

import type { SupportedSite, TargetRef } from "./adapter";
import type { OidcProvider } from "./oidc-providers";
import type { Reaction, TargetCounts } from "./reactions";

export const POLL_BATCH_MAX = 12;

// Max length of the vote message's `title`. Lives with the message shape, not
// with either side of the wire: the content script truncates to it before
// sending (ui/vote-client.ts) and the background rejects a longer one outright
// (background/message-guard.ts), so the two must read the same number.
export const TITLE_MAX = 300;

// Max length of a problem report's free-text note - same contract as TITLE_MAX, enforced by
// popup-report.tsx and background/message-guard.ts.
export const NOTE_MAX = 500;

// Max rows accepted from one history import file - same contract as TITLE_MAX, enforced by
// popup-history-data.tsx and background/message-guard.ts. The import is one IndexedDB
// transaction the popup blocks on, which is why it is not larger.
export const HISTORY_IMPORT_MAX = 100_000;

// Max UTF-8 bytes of one reaction emoji - one bound in every direction: the
// background rejects a larger inbound one (background/message-guard.ts), drops a
// larger one from an API response (background/api-read.ts), and the picker's
// Popular row filters the fetched list by it (shared/popular.ts), so that row
// cannot paint an item the click would then refuse. Size only, not shape: it has
// to clear the longest RGI emoji sequence (a kiss carrying two skin tones), with
// room for whatever a later Emoji release adds.
export const REACTION_BYTES_MAX = 64;

export type RuntimeMessage =
  | {
      type: "vote";
      target: TargetRef;
      reaction: Reaction | null;
      prevReaction: Reaction | null;
      /** Page/browser language fallback. */
      lang?: string;
      /** Page title at click time - stored device-locally for the History list, never sent to the server. */
      title?: string;
    }
  | { type: "fetchCount"; target: TargetRef; limit?: number }
  | { type: "pollCounts"; targets: TargetRef[]; resume: boolean }
  | {
      type: "report";
      site: string;
      host: string;
      url: string;
      targetCount: number;
      note?: string;
    }
  // One page of the signed-in account's reaction history, newest first.
  // `cursor` continues a previous page; `query`/`site`/`emoji`/`since` narrow
  // it in the background (AND) - the popup never holds more than the pages it
  // fetched. `since` is an epoch-ms lower bound on `ts`.
  | { type: "history:page"; cursor?: number; limit?: number; query?: string; site?: SupportedSite; emoji?: Reaction; since?: number }
  // Device-local aggregates for the History tab's facet chips - computed on
  // demand, nothing leaves the device. The optional fields are the same filter
  // `history:page` takes and scope the aggregates to it, so a chip's count is
  // what clicking it would actually list; omit them for the whole history.
  | { type: "history:stats"; query?: string; site?: SupportedSite; emoji?: Reaction; since?: number }
  // Export dumps the account's history as portable rows for a local JSON
  // download; import REPLACES the account's history with the file's rows
  // (deduped within the file, re-homed to the importing account).
  | { type: "history:export" }
  | { type: "history:import"; rows: PortableHistoryRow[] }
  // The popup's Debug tab: what the durable vote queue holds and why it is
  // sending nothing. Read-only; the queue is the background's alone.
  | { type: "queue:snapshot" }
  | { type: "auth:status" }
  | { type: "auth:openTab" }
  // Sent by the auth page once sign-in is done: activate the tab the sign-in was
  // started from and close the auth tab. Carries no target - the background
  // remembered it when the gate asked for the tab (background/auth-return.ts), so
  // a page cannot name a tab to jump to.
  | { type: "auth:returnToOrigin" }
  // Closes the auth tab where there is nowhere to return to - the sign-in was
  // started from the popup, so the page it belongs to is the popup, not a tab.
  | { type: "auth:closeTab" }
  | { type: "auth:signOut" }
  | { type: "auth:delete" }
  // The providers the auth page may offer, as the API lists them - the page
  // renders one button per id and hardcodes none (shared/oidc-providers.ts).
  | { type: "auth:providers" }
  // The provider sign-in, sent by the extension's auth page and by nothing else.
  // It runs in the service worker rather than on the page: the browser's identity
  // window is opened from there, and the session the code exchange creates is
  // written where it is used - it never travels back over this channel (see the
  // auth:signedIn response, which has no token field).
  // `chooser` asks the provider for its account picker instead of the account the
  // browser is already signed in as - the auth page sends it only from the control
  // that says so, and only for a provider that answers to it.
  | { type: "auth:signIn"; provider: OidcProvider; chooser?: boolean }
  | { type: "ui:injected"; targetCount: number };

// What the user did to produce a history row, so the popup can tint it.
// Optional on rows stored before this field existed (rendered untinted).
export type ReactionAction = "add" | "remove" | "change";

export type ReactionHistoryItem = {
  // Device-local IndexedDB row id - insertion order, and the paging cursor.
  id?: number;
  // Local-only id used to roll back an optimistic history row.
  historyId?: string;
  userId: string;
  target: TargetRef;
  reaction: Reaction;
  ts: number;
  action?: ReactionAction;
  // Page title at click time (device-local; the History list shows it under the
  // URL). Absent on rows recorded before titles were captured.
  title?: string;
};

// The portable subset of a history row used by export/import. Shaped like the
// vote payload (`{ site, targetId, targetUrl, reaction, ts }`) rather than the
// nested runtime `target`. Device-local ids and the owning `userId` are
// dropped - import re-homes rows to the current account. `targetId` stays: it
// is the canonical key (`site:targetId`), derived by the site adapters and not
// re-derivable from the URL in the background.
export interface PortableHistoryRow {
  site: SupportedSite;
  targetId: string;
  targetUrl: string;
  reaction: Reaction;
  ts: number;
  action?: ReactionAction;
}

// Schema version of the export file - bumped only when the file/row shape
// changes, independent of the extension release version (in `app.version`).
export const HISTORY_EXPORT_SCHEMA_VERSION = 1;

// The JSON shape of the download file. `format` is a magic marker so an import
// can reject unrelated JSON before touching stored history; `app` is
// informational provenance. No device/browser fields: the file is
// meant to be moved between machines and shared for support, so it must not
// carry a fingerprint the restore path never reads.
export interface HistoryExportFile {
  format: "emojery-history";
  schemaVersion: number;
  exportedAt: string;
  app: { name: string; version: string };
  reactions: PortableHistoryRow[];
}

// Device-local aggregates over one account's reaction history, scoped to the
// filter the request carried. `total` counts the rows that pass every part of
// it. Each distribution drops its OWN part first: `byEmoji` counts under the
// site/date/search filter with any emoji selection lifted, `bySite` under the
// emoji/date/search filter with any site selection lifted - so every key is a
// switch the user can take, and its number is the list they land on.
export interface HistoryStats {
  total: number;
  byEmoji: Record<string, number>;
  bySite: Record<string, number>;
}

export const EMPTY_HISTORY_STATS: HistoryStats = {
  total: 0,
  byEmoji: {},
  bySite: {},
};

// One queued vote as the Debug tab prints it: the fields that explain why it is
// still queued, and nothing else a queued vote carries (owner, title, language).
export interface QueuedVoteRow {
  id: number;
  target: TargetRef;
  reaction: Reaction | null;
  attempts: number;
  /** Epoch-ms before which this vote's own retry must not run; absent means eligible now. */
  nextAttemptAt?: number;
}

// The queue-wide hold: every vote waits for it before its own backoff counts.
export interface FlushSnapshot {
  nextAttemptAt: number;
  consecutiveFailures: number;
}

// Failure class a caller can switch on. The paired `message` is a fixed,
// credential-free string for developers - never render it, localize from `code`.
export type RuntimeErrorCode =
  // The request never reached the API (offline, blocked, aborted).
  | "network"
  // The API asked us to slow down (429).
  | "rate_limited"
  // The API answered but failed (5xx).
  | "server"
  // Anything else the background could not complete (storage, IndexedDB, an
  // unexpected 4xx) - the generic "try again" bucket.
  | "unavailable";

// Why a provider sign-in did not end in a session, classified by the background
// (identity.ts) so the auth page picks its copy by name and never sees a status
// or the API's machine string. `unavailable` is the generic bucket: an unexpected
// status, a session body the client could not read, no identity API at all.
export type SignInRefusal =
  // The identity window was closed before the provider answered.
  | "cancelled"
  // The provider refused or the API could not validate its answer.
  | "provider_denied"
  // A work, school or otherwise managed account: only personal accounts sign in.
  | "account_type_unsupported"
  // The account exists at the provider, but the API could not register it now.
  | "enrollment_failed"
  // The API stopped serving this build; the fix is an update.
  | "client_outdated"
  // The account has registered as many new devices as a day allows; a new one
  // signs in after midnight UTC.
  | "device_limit"
  | "unavailable";

export type RuntimeResponse =
  | { type: "ok" }
  | { type: "count"; data: TargetCounts }
  | { type: "counts"; data: Record<string, TargetCounts> }
  | { type: "history:page"; items: ReactionHistoryItem[]; cursor: number | null; authed: boolean }
  | { type: "history:stats"; stats: HistoryStats; authed: boolean }
  | { type: "history:export"; rows: PortableHistoryRow[]; authed: boolean }
  // Import replaces the account's whole history with the file's rows; `imported`
  // is how many were written, `replaced` how many were wiped first.
  | { type: "history:import"; imported: number; replaced: number; authed: boolean }
  | { type: "queue:snapshot"; votes: QueuedVoteRow[]; flush: FlushSnapshot }
  | {
      type: "auth:status";
      authed: boolean;
      userId: string | null;
      /** The provider the session was signed in with; null for a content script,
       *  which only needs the flag, and for a signed-out state. */
      provider: OidcProvider | null;
      /** The API retired this build (shared/client-outdated.ts): no vote, no sign-in. */
      outdated: boolean;
    }
  // `chooser` is the subset of `providers` that can be asked for a different
  // account; the page offers that control for those and no others.
  | { type: "auth:providers"; providers: OidcProvider[]; chooser: OidcProvider[] }
  // A refused sign-in names why (SignInRefusal above); neither answer carries the
  // new session - see the auth:signIn note above.
  // `returnsToPage` is not about the exchange: it is what the done step does next.
  // True when this sign-in started from a page's sign-in gate and that tab is still
  // open, which is the only case where the page offers to take the user back.
  | { type: "auth:signedIn"; ok: true; returnsToPage?: boolean }
  | { type: "auth:signedIn"; ok: false; refusal: SignInRefusal }
  | { type: "error"; code: RuntimeErrorCode; message: string };

export type VoteBroadcast = {
  target: TargetRef;
  reaction: Reaction | null;
  prevReaction: Reaction | null;
};

export type VoteSyncMessage = { type: "voteSync" } & VoteBroadcast;
