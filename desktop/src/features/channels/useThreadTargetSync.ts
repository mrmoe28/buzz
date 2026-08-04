import * as React from "react";

import type { PanelValueSetter } from "@/features/channels/ui/useChannelPanelHistoryState";
import type { TimelineMessage } from "@/features/messages/types";
import { useAutoOpenAgentThread } from "@/features/messages/useAutoOpenAgentThread";
import type { Channel } from "@/shared/api/types";

/**
 * Keeps thread-panel and edit-composer targets consistent with the messages
 * that are actually loaded: closes the thread panel when its head message
 * disappears, seeds the reply target from the thread head, clears stale
 * reply/edit targets that no longer resolve to a message, and opens the panel
 * when an incoming reply lands in a thread you are not already reading.
 */
export function useThreadTargetSync({
  activeChannel,
  clearOptimisticThreadOverride,
  editTargetId,
  editTargetMessage,
  isTimelineLoading,
  openThreadHeadId,
  openThreadHeadMessage,
  setEditTargetId,
  setExpandedThreadReplyIds,
  setOpenThreadHeadId,
  setThreadReplyTargetId,
  setThreadScrollTargetId,
  threadReplyTargetId,
  threadReplyTargetMessage,
}: {
  activeChannel: Channel | null;
  clearOptimisticThreadOverride: () => void;
  editTargetId: string | null;
  editTargetMessage: TimelineMessage | null;
  isTimelineLoading: boolean;
  openThreadHeadId: string | null;
  openThreadHeadMessage: TimelineMessage | null;
  setEditTargetId: (id: string | null) => void;
  setExpandedThreadReplyIds: (ids: Set<string>) => void;
  setOpenThreadHeadId: PanelValueSetter;
  setThreadReplyTargetId: (id: string | null) => void;
  setThreadScrollTargetId: (id: string | null) => void;
  threadReplyTargetId: string | null;
  threadReplyTargetMessage: TimelineMessage | null;
}) {
  useAutoOpenAgentThread({
    activeChannel,
    openThreadHeadId,
    setOpenThreadHeadId,
  });

  React.useEffect(() => {
    if (openThreadHeadId && !openThreadHeadMessage) {
      if (isTimelineLoading) {
        return;
      }
      clearOptimisticThreadOverride();
      setOpenThreadHeadId(null, { replace: true });
      setExpandedThreadReplyIds(new Set());
      setThreadScrollTargetId(null);
      return;
    }

    if (openThreadHeadMessage && !threadReplyTargetId) {
      setThreadReplyTargetId(openThreadHeadMessage.id);
      return;
    }

    if (threadReplyTargetId && !threadReplyTargetMessage) {
      setThreadReplyTargetId(openThreadHeadMessage?.id ?? null);
    }
    if (editTargetId && !editTargetMessage) {
      setEditTargetId(null);
    }
  }, [
    clearOptimisticThreadOverride,
    editTargetId,
    editTargetMessage,
    isTimelineLoading,
    openThreadHeadId,
    openThreadHeadMessage,
    setEditTargetId,
    setExpandedThreadReplyIds,
    setOpenThreadHeadId,
    setThreadReplyTargetId,
    setThreadScrollTargetId,
    threadReplyTargetId,
    threadReplyTargetMessage,
  ]);
}
