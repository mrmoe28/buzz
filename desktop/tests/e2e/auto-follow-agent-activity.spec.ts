import { expect, test, type Page } from "@playwright/test";

import { installMockBridge, TEST_IDENTITIES } from "../helpers/bridge";

const CHANNEL_GENERAL = "9a1657ac-f7aa-5db0-b632-d8bbeb6dfb50";
const AGENT_PUBKEY = TEST_IDENTITIES.charlie.pubkey;
const OTHER_AGENT_PUBKEY = TEST_IDENTITIES.tyler.pubkey;

async function seedActiveTurn(page: Page, agentPubkey: string, turnId: string) {
  await page.waitForFunction(
    () =>
      typeof (window as Window & { __BUZZ_E2E_SEED_ACTIVE_TURNS__?: unknown })
        .__BUZZ_E2E_SEED_ACTIVE_TURNS__ === "function",
  );
  await page.evaluate(
    ({ pubkey, channelId, id }) => {
      (
        window as Window & {
          __BUZZ_E2E_SEED_ACTIVE_TURNS__?: (input: {
            agentPubkey: string;
            channelId: string;
            turnId: string;
          }) => void;
        }
      ).__BUZZ_E2E_SEED_ACTIVE_TURNS__?.({
        agentPubkey: pubkey,
        channelId,
        turnId: id,
      });
    },
    { pubkey: agentPubkey, channelId: CHANNEL_GENERAL, id: turnId },
  );
}

async function openGeneral(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("channel-general").click();
  await expect(page.getByTestId("chat-title")).toHaveText("general");
}

test.describe("auto-follow agent activity", () => {
  // The panel used to open only beside a DM. A team channel is the case this
  // guards: sending in #general and having an agent pick the turn up should
  // surface the activity panel with no click.
  test("opens the activity panel in a team channel when an agent starts a turn", async ({
    page,
  }) => {
    await installMockBridge(page, {
      managedAgents: [
        {
          pubkey: AGENT_PUBKEY,
          name: "Charlie",
          status: "running",
          channelNames: ["general"],
        },
      ],
    });

    await openGeneral(page);
    await expect(page.getByTestId("agent-session-thread-panel")).toBeHidden();

    await seedActiveTurn(page, AGENT_PUBKEY, "auto-follow-channel");

    await expect(page.getByTestId("agent-session-thread-panel")).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByTestId("agent-session-agent-name")).toHaveText(
      "Charlie",
    );
  });

  // Two agents working at once used to abstain entirely. Now the first one
  // is followed, and it stays put instead of flipping when the second starts.
  test("follows the first agent and does not flip when a second starts", async ({
    page,
  }) => {
    await installMockBridge(page, {
      managedAgents: [
        {
          pubkey: AGENT_PUBKEY,
          name: "Charlie",
          status: "running",
          channelNames: ["general"],
        },
        {
          pubkey: OTHER_AGENT_PUBKEY,
          name: "Tyler",
          status: "running",
          channelNames: ["general"],
        },
      ],
    });

    await openGeneral(page);
    await seedActiveTurn(page, AGENT_PUBKEY, "auto-follow-first");
    await expect(page.getByTestId("agent-session-agent-name")).toHaveText(
      "Charlie",
      { timeout: 10_000 },
    );

    await seedActiveTurn(page, OTHER_AGENT_PUBKEY, "auto-follow-second");
    await expect(page.getByTestId("agent-session-agent-name")).toHaveText(
      "Charlie",
    );
  });

  // The activity panel now takes the auxiliary slot even when a thread holds
  // it — and marks the agent followed, so reopening that thread during the
  // same turn is not hijacked a second time.
  test("takes the slot from an open thread, but only once per turn", async ({
    page,
  }) => {
    await installMockBridge(page, {
      managedAgents: [
        {
          pubkey: AGENT_PUBKEY,
          name: "Charlie",
          status: "running",
          channelNames: ["general"],
        },
      ],
    });

    await openGeneral(page);

    const replyButton = page.locator('[data-testid^="reply-message-"]').first();
    await expect(replyButton).toBeVisible();
    await replyButton.click({ force: true });
    await expect(page.getByTestId("message-thread-panel")).toBeVisible();

    await seedActiveTurn(page, AGENT_PUBKEY, "auto-follow-over-thread");

    await expect(page.getByTestId("agent-session-thread-panel")).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByTestId("message-thread-panel")).toBeHidden();

    // Reopen the thread while the same turn is still running: it must stay.
    await replyButton.click({ force: true });
    await expect(page.getByTestId("message-thread-panel")).toBeVisible();
    await expect(page.getByTestId("agent-session-thread-panel")).toBeHidden();
    await expect(page.getByTestId("message-thread-panel")).toBeVisible({
      timeout: 3_000,
    });
  });
});
