import * as React from "react";

import { useKnownAgentPubkeys } from "@/features/agents/useKnownAgentPubkeys";
import { invokeTauri } from "@/shared/api/tauri";
import { normalizePubkey } from "@/shared/lib/pubkey";
import type { RelayEvent } from "@/shared/api/types";
import { trackAgentSpeech } from "./agentSpeechState";
import { stripForSpeech } from "./stripForSpeech";

/**
 * Speaks agent replies that arrive in ordinary channels.
 *
 * The huddle TTS path (`useTtsSubscription`) only covers ephemeral huddle
 * channels and requires a live call. This is the timeline equivalent: an agent
 * posts a normal message and the desktop reads it aloud. The backend owns the
 * enable/disable check, so this only decides *what* is eligible to be spoken.
 */
export function useChatSpeech(): (event: RelayEvent) => void {
  const agentPubkeys = useKnownAgentPubkeys();

  return React.useCallback(
    (event: RelayEvent) => {
      if (!agentPubkeys.has(normalizePubkey(event.pubkey))) return;
      const text = stripForSpeech(event.content);
      if (!text) return;
      // `speakerPubkey` selects that agent's own voice — without it every
      // agent in the channel is read out by the same one.
      void invokeTauri<void>("speak_chat_message", {
        text,
        speakerPubkey: event.pubkey,
      })
        .then(() => {
          trackAgentSpeech();
        })
        .catch((error) => {
          console.warn("[chat-tts] speak failed:", error);
        });
    },
    [agentPubkeys],
  );
}
