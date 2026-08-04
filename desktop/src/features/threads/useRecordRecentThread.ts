import * as React from "react";

import { recordRecentThread } from "@/features/threads/recentThreadsStore";

/**
 * Tracks every thread panel the viewer opens (regardless of entry point —
 * @-mention, notification click-through, search) so it can be reopened
 * later from the "Active Threads" sidebar section. Keyed by rootId; only
 * records once the head message has actually resolved so the sidebar entry
 * has a real preview instead of a blank placeholder.
 */
export function useRecordRecentThread(args: {
  currentPubkey: string | undefined;
  threadRootId: string | null;
  channelId: string | null;
  channelName: string;
  threadHeadBody: string | undefined;
}): void {
  const {
    currentPubkey,
    threadRootId,
    channelId,
    channelName,
    threadHeadBody,
  } = args;

  React.useEffect(() => {
    if (!currentPubkey || !threadRootId || !channelId) return;
    if (threadHeadBody === undefined) return;
    recordRecentThread({
      pubkey: currentPubkey,
      rootId: threadRootId,
      channelId,
      channelName,
      preview: threadHeadBody.slice(0, 140),
    });
  }, [currentPubkey, threadRootId, channelId, channelName, threadHeadBody]);
}
