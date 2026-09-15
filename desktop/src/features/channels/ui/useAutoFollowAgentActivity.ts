import * as React from "react";

import { useChannelWorkingAgentPubkeys } from "@/features/agents/agentWorkingSignal";
import { useIsAuxiliaryPanelOverlay } from "@/shared/hooks/use-mobile";
import { normalizePubkey } from "@/shared/lib/pubkey";
import {
  pruneDismissedPubkeys,
  resolveAutoFollowPubkey,
} from "./autoFollowAgentActivity";
import type { ChannelAgentSessionAgent } from "./useChannelAgentSessions";

type UseAutoFollowAgentActivityOptions = {
  activeChannelId: string | null;
  agentSessionAgents: ChannelAgentSessionAgent[];
  isAgentSessionOpen: boolean;
  /**
   * Opens the panel on the resolved agent. Owned by the caller because it also
   * has to stand down whatever panel held the slot and record it as the back
   * target — state this hook does not carry.
   */
  onAutoFollow: (pubkey: string) => void;
};

/**
 * Opens the activity panel beside the timeline when an agent starts a turn,
 * in DMs and team channels alike.
 *
 * Narrowness is judged by {@link useIsAuxiliaryPanelOverlay} (viewport
 * width), while ChannelScreen's own `isSinglePanelView` measures the channel
 * content element. The two disagree in a band where a wide viewport holds a
 * narrow content pane; ChannelPane already accepts that same approximation
 * for its overlay behavior, and erring toward "not narrow" only means
 * auto-follow declines to open in a case where a click still works.
 */
export function useAutoFollowAgentActivity({
  activeChannelId,
  agentSessionAgents,
  isAgentSessionOpen,
  onAutoFollow,
}: UseAutoFollowAgentActivityOptions) {
  const workingPubkeys = useChannelWorkingAgentPubkeys(activeChannelId);
  const isNarrowLayout = useIsAuxiliaryPanelOverlay();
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
      dismissedPubkeys: dismissedRef.current,
      eligiblePubkeys,
      isAgentSessionOpen,
      isNarrowLayout,
      workingPubkeys,
    });
    if (!pubkey) {
      return;
    }
    // Follow once per turn. The panel now displaces a thread or profile
    // instead of standing down for it, so without this the viewer could never
    // reopen that thread — every reopen would be taken over again. The prune
    // above clears the mark when the turn ends, so the next turn follows.
    dismissedRef.current = new Set(dismissedRef.current).add(pubkey);
    onAutoFollow(pubkey);
  }, [
    activeChannelId,
    eligiblePubkeys,
    isAgentSessionOpen,
    isNarrowLayout,
    onAutoFollow,
    workingPubkeys,
  ]);

  return { markAutoFollowDismissed };
}
