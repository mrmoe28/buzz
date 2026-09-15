import assert from "node:assert/strict";
import test from "node:test";

import {
  pruneDismissedPubkeys,
  resolveAutoFollowPubkey,
} from "./autoFollowAgentActivity.ts";

const AGENT = "a".repeat(64);
const OTHER = "b".repeat(64);

function input(overrides = {}) {
  return {
    dismissedPubkeys: new Set(),
    eligiblePubkeys: new Set([AGENT]),
    isAgentSessionOpen: false,
    isNarrowLayout: false,
    workingPubkeys: [AGENT],
    ...overrides,
  };
}

// ---- resolveAutoFollowPubkey ----

test("follows the single working agent", () => {
  assert.equal(resolveAutoFollowPubkey(input()), AGENT);
});

test("follows in team channels too, not just DMs", () => {
  assert.equal(resolveAutoFollowPubkey(input()), AGENT);
});

test("does not follow when the panel would cover the timeline", () => {
  assert.equal(resolveAutoFollowPubkey(input({ isNarrowLayout: true })), null);
});

test("does not displace an agent session the viewer already has open", () => {
  assert.equal(
    resolveAutoFollowPubkey(input({ isAgentSessionOpen: true })),
    null,
  );
});

test("follows the first eligible agent when several are working", () => {
  assert.equal(
    resolveAutoFollowPubkey(
      input({
        eligiblePubkeys: new Set([AGENT, OTHER]),
        workingPubkeys: [AGENT, OTHER],
      }),
    ),
    AGENT,
  );
});

test("skips past a dismissed agent to the next one working", () => {
  assert.equal(
    resolveAutoFollowPubkey(
      input({
        dismissedPubkeys: new Set([AGENT]),
        eligiblePubkeys: new Set([AGENT, OTHER]),
        workingPubkeys: [AGENT, OTHER],
      }),
    ),
    OTHER,
  );
});

test("skips past an agent the panel cannot display", () => {
  assert.equal(
    resolveAutoFollowPubkey(
      input({
        eligiblePubkeys: new Set([OTHER]),
        workingPubkeys: [AGENT, OTHER],
      }),
    ),
    OTHER,
  );
});

test("does nothing when no agent is working", () => {
  assert.equal(resolveAutoFollowPubkey(input({ workingPubkeys: [] })), null);
});

test("honors a dismissal for the working agent", () => {
  assert.equal(
    resolveAutoFollowPubkey(input({ dismissedPubkeys: new Set([AGENT]) })),
    null,
  );
});

test("a dismissal for another agent does not block this one", () => {
  assert.equal(
    resolveAutoFollowPubkey(input({ dismissedPubkeys: new Set([OTHER]) })),
    AGENT,
  );
});

// Regression guard: the stale-param effect in useChannelAgentSessions closes
// any session whose agent is not in agentSessionAgents. Auto-following an
// ineligible agent would make the two effects fight forever.
test("does not follow an agent the session panel cannot display", () => {
  assert.equal(
    resolveAutoFollowPubkey(input({ eligiblePubkeys: new Set() })),
    null,
  );
  assert.equal(
    resolveAutoFollowPubkey(input({ eligiblePubkeys: new Set([OTHER]) })),
    null,
  );
});

// ---- pruneDismissedPubkeys ----

test("pruneDismissedPubkeys drops agents that stopped working", () => {
  const pruned = pruneDismissedPubkeys(new Set([AGENT, OTHER]), [OTHER]);
  assert.deepEqual([...pruned], [OTHER]);
});

test("pruneDismissedPubkeys clears everything once all turns end", () => {
  assert.equal(pruneDismissedPubkeys(new Set([AGENT]), []).size, 0);
});

test("pruneDismissedPubkeys keeps identity when nothing changed", () => {
  const dismissed = new Set([AGENT]);
  assert.equal(pruneDismissedPubkeys(dismissed, [AGENT]), dismissed);
  const empty = new Set();
  assert.equal(pruneDismissedPubkeys(empty, [AGENT]), empty);
});

// A dismissal survives its own turn: still working, still suppressed.
test("dismissal persists while the agent keeps working", () => {
  const dismissed = pruneDismissedPubkeys(new Set([AGENT]), [AGENT]);
  assert.equal(
    resolveAutoFollowPubkey(input({ dismissedPubkeys: dismissed })),
    null,
  );
});

// ...and expires once it stops, so the next turn follows again.
test("dismissal expires when the turn ends", () => {
  const dismissed = pruneDismissedPubkeys(new Set([AGENT]), []);
  assert.equal(
    resolveAutoFollowPubkey(input({ dismissedPubkeys: dismissed })),
    AGENT,
  );
});
