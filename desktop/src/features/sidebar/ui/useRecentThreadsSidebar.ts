import * as React from "react";

import {
  removeRecentThread,
  useRecentThreads,
  type RecentThread,
} from "@/features/threads/recentThreadsStore";
import type { SearchHit } from "@/shared/api/types";

/**
 * Sidebar-facing wiring for the "Active Threads" list: reads the recorded
 * threads for the current identity and adapts click/remove actions to the
 * existing search-hit navigation path (`onOpenSearchResult` already knows
 * how to open a specific thread panel by rootId).
 */
export function useRecentThreadsSidebar(
  currentPubkey: string | undefined,
  onOpenSearchResult: (hit: SearchHit) => void,
): {
  recentThreads: RecentThread[];
  onOpenThread: (thread: RecentThread) => void;
  onRemoveThread: (thread: RecentThread) => void;
} {
  const recentThreads = useRecentThreads(currentPubkey);

  const onOpenThread = React.useCallback(
    (thread: RecentThread) => {
      onOpenSearchResult({
        eventId: thread.rootId,
        content: thread.preview,
        kind: 9,
        pubkey: "",
        channelId: thread.channelId,
        channelName: thread.channelName,
        createdAt: Math.floor(thread.lastActivityAt / 1_000),
        score: 0,
        threadRootId: thread.rootId,
      });
    },
    [onOpenSearchResult],
  );

  const onRemoveThread = React.useCallback(
    (thread: RecentThread) => {
      if (!currentPubkey) return;
      removeRecentThread(currentPubkey, thread.rootId);
    },
    [currentPubkey],
  );

  return { recentThreads, onOpenThread, onRemoveThread };
}
