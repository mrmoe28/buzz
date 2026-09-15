/**
 * Auto-follow decision for the activity panel.
 *
 * Watching an agent work used to require a click on the composer activity
 * chip for every turn, and the open panel is URL-backed (`?agentSession=`)
 * so it does not survive navigating away and back. Auto-follow opens the
 * panel beside the timeline on its own when any agent starts a turn, in a DM
 * or in a team channel.
 *
 * Kept as a pure module (no React / router imports) so the policy can be
 * asserted directly in tests — the hook in `useAutoFollowDmAgentActivity`
 * only wires signals into it.
 */

export type AutoFollowInput = {
  /** Normalized pubkeys the viewer closed during the current turn. */
  dismissedPubkeys: ReadonlySet<string>;
  /**
   * Normalized pubkeys the agent-session panel can actually display. Auto-
   * following anything outside this set would fight the stale-param effect
   * in useChannelAgentSessions, which closes a session whose agent is not in
   * the list — open, close, open, forever.
   */
  eligiblePubkeys: ReadonlySet<string>;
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
 * - Narrow layout: below the auxiliary-panel breakpoint the panel covers the
 *   timeline rather than docking beside it, which is the exact
 *   click-there-click-back friction auto-follow exists to remove.
 * - The agent-session panel is already open: that keeps the panel from
 *   flipping between agents in a channel where several work at once — the
 *   first one followed stays put until closed.
 *
 * A thread, profile, or channel-management panel does NOT hold it off: the
 * activity panel takes the slot. The caller records the displaced panel as the
 * back target, and marks the agent followed so this fires once per turn —
 * without that, reopening the thread would just be hijacked again.
 * - Dismissed: closing the panel mid-turn means "not this turn".
 */
export function resolveAutoFollowPubkey({
  dismissedPubkeys,
  eligiblePubkeys,
  isAgentSessionOpen,
  isNarrowLayout,
  workingPubkeys,
}: AutoFollowInput): string | null {
  if (isNarrowLayout || isAgentSessionOpen) {
    return null;
  }
  // With several agents working, follow the first one the panel can show and
  // the viewer has not dismissed. `isAgentSessionOpen` above then pins it, so
  // the choice is made once per turn rather than re-picked every render.
  for (const pubkey of workingPubkeys) {
    if (!pubkey || dismissedPubkeys.has(pubkey)) {
      continue;
    }
    if (eligiblePubkeys.has(pubkey)) {
      return pubkey;
    }
  }
  return null;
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
