import * as React from "react";
import { useSearch } from "@tanstack/react-router";

import { useChannelWorkingAgentPubkeys } from "@/features/agents/agentWorkingSignal";
import type { Channel } from "@/shared/api/types";
import { useIsAuxiliaryPanelOverlay } from "@/shared/hooks/use-mobile";
import { normalizePubkey } from "@/shared/lib/pubkey";
import {
  pruneDismissedPubkeys,
  resolveAutoFollowPubkey,
} from "./autoFollowAgentActivity";
import type { ChannelAgentSessionAgent } from "./useChannelAgentSessions";
import type { PanelValueSetter } from "./useChannelPanelHistoryState";

type UseAutoFollowDmAgentActivityOptions = {
  activeChannel: Channel | null;
  activeChannelId: string | null;
  agentSessionAgents: ChannelAgentSessionAgent[];
  isAgentSessionOpen: boolean;
  openThreadHeadId: string | null;
  profilePanelPubkey: string | null;
  setOpenAgentSessionChannelId: PanelValueSetter;
  setOpenAgentSessionPubkey: PanelValueSetter;
};

/**
 * Opens the activity panel beside a DM when the agent starts a turn.
 *
 * `channelManagement` is read straight off the router search rather than
 * threaded down as a prop: ChannelScreen and ChannelPane both sit exactly on
 * the 1000-line file ceiling, so neither can carry another line. Only the
 * read is taken here — every write still goes through the single
 * useChannelPanelHistoryState instance owned by ChannelScreen, so the patch
 * coalescing in useHistorySearchState keeps working.
 *
 * Narrowness is judged by {@link useIsAuxiliaryPanelOverlay} (viewport
 * width), while ChannelScreen's own `isSinglePanelView` measures the channel
 * content element. The two disagree in a band where a wide viewport holds a
 * narrow content pane; ChannelPane already accepts that same approximation
 * for its overlay behavior, and erring toward "not narrow" only means
 * auto-follow declines to open in a case where a click still works.
 */
export function useAutoFollowDmAgentActivity({
  activeChannel,
  activeChannelId,
  agentSessionAgents,
  isAgentSessionOpen,
  openThreadHeadId,
  profilePanelPubkey,
  setOpenAgentSessionChannelId,
  setOpenAgentSessionPubkey,
}: UseAutoFollowDmAgentActivityOptions) {
  const workingPubkeys = useChannelWorkingAgentPubkeys(activeChannelId);
  const isNarrowLayout = useIsAuxiliaryPanelOverlay();
  const search = useSearch({ strict: false } as never) as {
    channelManagement?: string;
  };
  const channelManagementOpen = search.channelManagement != null;

  const eligiblePubkeys = React.useMemo(
    () =>
      new Set(agentSessionAgents.map((agent) => normalizePubkey(agent.pubkey))),
    [agentSessionAgents],
  );

  const dismissedRef = React.useRef<ReadonlySet<string>>(new Set<string>());
  const dismissedChannelRef = React.useRef(activeChannelId);

  const markAutoFollowDismissed = React.useCallback(
    (pubkey: string | null | undefined) => {
      if (!pubkey) {
        return;
      }
      dismissedRef.current = new Set(dismissedRef.current).add(
        normalizePubkey(pubkey),
      );
    },
    [],
  );

  React.useEffect(() => {
    // A dismissal belongs to the channel it was made in; carrying it across a
    // channel switch would suppress a different conversation's first turn.
    // Reset here rather than in an effect keyed on activeChannelId so it
    // always lands before the decision below, never a render later.
    if (dismissedChannelRef.current !== activeChannelId) {
      dismissedChannelRef.current = activeChannelId;
      dismissedRef.current = new Set<string>();
    }
    dismissedRef.current = pruneDismissedPubkeys(
      dismissedRef.current,
      workingPubkeys,
    );
    const pubkey = resolveAutoFollowPubkey({
      channelType: activeChannel?.channelType,
      dismissedPubkeys: dismissedRef.current,
      eligiblePubkeys,
      hasOpenAuxiliaryPanel:
        openThreadHeadId != null ||
        profilePanelPubkey != null ||
        channelManagementOpen,
      isAgentSessionOpen,
      isNarrowLayout,
      workingPubkeys,
    });
    if (!pubkey) {
      return;
    }
    // `replace` so a turn starting while you read does not bury the channel
    // in history — back should still leave the channel, not undo a panel you
    // never asked to open.
    setOpenAgentSessionPubkey(pubkey, { replace: true });
    setOpenAgentSessionChannelId(activeChannelId ?? null, { replace: true });
  }, [
    activeChannel?.channelType,
    activeChannelId,
    channelManagementOpen,
    eligiblePubkeys,
    isAgentSessionOpen,
    isNarrowLayout,
    openThreadHeadId,
    profilePanelPubkey,
    setOpenAgentSessionChannelId,
    setOpenAgentSessionPubkey,
    workingPubkeys,
  ]);

  return { markAutoFollowDismissed };
}
