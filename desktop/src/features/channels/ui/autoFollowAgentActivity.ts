/**
 * Auto-follow decision for the DM activity panel.
 *
 * Watching an agent work used to require a click on the composer activity
 * chip for every turn, and the open panel is URL-backed (`?agentSession=`)
 * so it does not survive navigating away and back. Auto-follow opens the
 * panel beside the timeline on its own when the agent in a DM starts a turn.
 *
 * Kept as a pure module (no React / router imports) so the policy can be
 * asserted directly in tests — the hook in `useAutoFollowDmAgentActivity`
 * only wires signals into it.
 */

export type AutoFollowInput = {
  /** `channelType` of the active channel; only `"dm"` auto-follows. */
  channelType: string | null | undefined;
  /** Normalized pubkeys the viewer closed during the current turn. */
  dismissedPubkeys: ReadonlySet<string>;
  /**
   * Normalized pubkeys the agent-session panel can actually display. Auto-
   * following anything outside this set would fight the stale-param effect
   * in useChannelAgentSessions, which closes a session whose agent is not in
   * the list — open, close, open, forever.
   */
  eligiblePubkeys: ReadonlySet<string>;
  /** A thread, profile, or channel-management panel is already showing. */
  hasOpenAuxiliaryPanel: boolean;
  /** The agent-session panel is already open. */
  isAgentSessionOpen: boolean;
  /** The auxiliary panel would cover the timeline instead of docking beside it. */
  isNarrowLayout: boolean;
  /** Normalized pubkeys of agents currently working in this channel. */
  workingPubkeys: readonly string[];
};

/**
 * The agent to auto-follow, or null to leave the panel alone.
 *
 * Deliberately conservative — every "no" below is a case where opening a
 * panel unasked would take something away from the viewer:
 *
 * - Non-DM channels: several agents can work at once in a team channel, and
 *   the panel would flip between them while you read.
 * - Narrow layout: below the auxiliary-panel breakpoint the panel covers the
 *   timeline rather than docking beside it, which is the exact
 *   click-there-click-back friction auto-follow exists to remove.
 * - Any panel already open: a thread, profile, management, or agent session
 *   the viewer opened deliberately outranks one we opened for them.
 * - More than one agent working: there is no non-arbitrary choice, and
 *   picking one would make the panel jump as turns start and stop.
 * - Dismissed: closing the panel mid-turn means "not this turn".
 */
export function resolveAutoFollowPubkey({
  channelType,
  dismissedPubkeys,
  eligiblePubkeys,
  hasOpenAuxiliaryPanel,
  isAgentSessionOpen,
  isNarrowLayout,
  workingPubkeys,
}: AutoFollowInput): string | null {
  if (channelType !== "dm") {
    return null;
  }
  if (isNarrowLayout || isAgentSessionOpen || hasOpenAuxiliaryPanel) {
    return null;
  }
  if (workingPubkeys.length !== 1) {
    return null;
  }
  const pubkey = workingPubkeys[0];
  if (!pubkey || dismissedPubkeys.has(pubkey)) {
    return null;
  }
  return eligiblePubkeys.has(pubkey) ? pubkey : null;
}

/**
 * Drop dismissals for agents that have stopped working, so the next turn
 * auto-follows again. A dismissal suppresses the turn it was made in, not
 * the agent forever — without this prune, closing the panel once would
 * silently opt that agent out for the rest of the session.
 *
 * Returns the same Set instance when nothing changed so the caller can keep
 * it in a ref without churning identity every render.
 */
export function pruneDismissedPubkeys(
  dismissedPubkeys: ReadonlySet<string>,
  workingPubkeys: readonly string[],
): ReadonlySet<string> {
  if (dismissedPubkeys.size === 0) {
    return dismissedPubkeys;
  }
  const working = new Set(workingPubkeys);
  const retained = new Set<string>();
  for (const pubkey of dismissedPubkeys) {
    if (working.has(pubkey)) {
      retained.add(pubkey);
    }
  }
  return retained.size === dismissedPubkeys.size ? dismissedPubkeys : retained;
}
