import * as React from "react";

const STORAGE_KEY_PREFIX = "buzz-recent-threads.v1";
const MAX_RECENT_THREADS = 15;
const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1_000;

export type RecentThread = {
  rootId: string;
  channelId: string;
  channelName: string;
  preview: string;
  lastActivityAt: number;
};

type RecentThreadsStore = {
  version: 1;
  threads: RecentThread[];
};

const DEFAULT_STORE: RecentThreadsStore = { version: 1, threads: [] };

function storageKey(pubkey: string): string {
  return `${STORAGE_KEY_PREFIX}:${pubkey}`;
}

function parsePayload(json: unknown): RecentThreadsStore | null {
  if (typeof json !== "object" || json === null) return null;
  const obj = json as Record<string, unknown>;
  if (obj.version !== 1 || !Array.isArray(obj.threads)) return null;
  const threads = obj.threads.filter(
    (t): t is RecentThread =>
      typeof t === "object" &&
      t !== null &&
      typeof (t as RecentThread).rootId === "string" &&
      typeof (t as RecentThread).channelId === "string" &&
      typeof (t as RecentThread).channelName === "string" &&
      typeof (t as RecentThread).preview === "string" &&
      typeof (t as RecentThread).lastActivityAt === "number",
  );
  return { version: 1, threads };
}

function readStore(pubkey: string): RecentThreadsStore {
  try {
    const raw = window.localStorage.getItem(storageKey(pubkey));
    if (!raw) return DEFAULT_STORE;
    return parsePayload(JSON.parse(raw)) ?? DEFAULT_STORE;
  } catch {
    return DEFAULT_STORE;
  }
}

function writeStore(pubkey: string, store: RecentThreadsStore): void {
  try {
    window.localStorage.setItem(storageKey(pubkey), JSON.stringify(store));
  } catch {
    // Best-effort persistence — a full localStorage quota shouldn't crash
    // thread tracking, it just won't survive a reload.
  }
}

function pruneStale(
  store: RecentThreadsStore,
  now: number,
): RecentThreadsStore {
  const threads = store.threads.filter(
    (t) => now - t.lastActivityAt <= STALE_AFTER_MS,
  );
  if (threads.length === store.threads.length) return store;
  return { ...store, threads };
}

const listeners = new Set<() => void>();
let snapshot: RecentThreadsStore = DEFAULT_STORE;
let currentPubkey: string | undefined;

function notify(): void {
  for (const listener of listeners) listener();
}

function loadForScope(pubkey: string | undefined): void {
  currentPubkey = pubkey;
  snapshot = pubkey ? pruneStale(readStore(pubkey), Date.now()) : DEFAULT_STORE;
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): RecentThreadsStore {
  return snapshot;
}

/**
 * Records that a thread panel was opened (or received a new reply), moving
 * it to the front of the recent-threads list so it can be reopened from the
 * sidebar later. Caps the list at `MAX_RECENT_THREADS` and drops the oldest
 * entries first.
 */
export function recordRecentThread(input: {
  pubkey: string;
  rootId: string;
  channelId: string;
  channelName: string;
  preview: string;
}): void {
  if (currentPubkey !== input.pubkey) {
    loadForScope(input.pubkey);
  }
  const withoutExisting = snapshot.threads.filter(
    (t) => t.rootId !== input.rootId,
  );
  const next: RecentThreadsStore = {
    version: 1,
    threads: [
      {
        rootId: input.rootId,
        channelId: input.channelId,
        channelName: input.channelName,
        preview: input.preview,
        lastActivityAt: Date.now(),
      },
      ...withoutExisting,
    ].slice(0, MAX_RECENT_THREADS),
  };
  snapshot = next;
  writeStore(input.pubkey, next);
  notify();
}

export function removeRecentThread(pubkey: string, rootId: string): void {
  if (currentPubkey !== pubkey) {
    loadForScope(pubkey);
  }
  const next: RecentThreadsStore = {
    version: 1,
    threads: snapshot.threads.filter((t) => t.rootId !== rootId),
  };
  snapshot = next;
  writeStore(pubkey, next);
  notify();
}

/** Reset on community/relay switch — module state is scoped per-call via loadForScope. */
export function resetRecentThreadsStore(): void {
  snapshot = DEFAULT_STORE;
  currentPubkey = undefined;
  notify();
}

export function useRecentThreads(pubkey: string | undefined): RecentThread[] {
  React.useEffect(() => {
    loadForScope(pubkey);
  }, [pubkey]);

  const store = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => DEFAULT_STORE,
  );
  return pubkey ? store.threads : DEFAULT_STORE.threads;
}
