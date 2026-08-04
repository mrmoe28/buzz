import { Square, Volume2 } from "lucide-react";
import * as React from "react";

import { Button } from "@/shared/ui/button";
import {
  getAgentSpeaking,
  stopAgentSpeech,
  subscribeAgentSpeech,
} from "../lib/agentSpeechState";

/**
 * Floating "Stop" control shown while an agent is reading a message aloud.
 *
 * Muting agent speech entirely (the huddle speaker toggle, or the setting)
 * silences every future reply too. This stops only what is playing now, and
 * `Escape` does the same thing without aiming at the button.
 */
export function AgentSpeechStopButton() {
  const speaking = React.useSyncExternalStore(
    subscribeAgentSpeech,
    getAgentSpeaking,
  );

  React.useEffect(() => {
    if (!speaking) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      void stopAgentSpeech();
    };
    // Capture phase: dialogs and menus stop Escape before it reaches window.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [speaking]);

  if (!speaking) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center">
      <Button
        aria-label="Stop agent speech"
        className="pointer-events-auto gap-2 rounded-full shadow-lg"
        onClick={() => void stopAgentSpeech()}
        size="sm"
        type="button"
        variant="secondary"
      >
        <Volume2 aria-hidden="true" className="h-4 w-4" />
        <span>Speaking</span>
        <span className="flex items-center gap-1 font-medium">
          <Square aria-hidden="true" className="h-3 w-3 fill-current" />
          Stop
        </span>
        <kbd className="rounded border border-foreground/15 px-1 py-0.5 text-2xs text-foreground/60">
          Esc
        </kbd>
      </Button>
    </div>
  );
}
