import * as React from "react";
import { Mic, MicOff } from "lucide-react";

import { Button } from "@/shared/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/shared/ui/tooltip";
import type { UseDictationResult } from "../lib/useDictation";

/** Bars rendered in the listening-state level meter. */
const METER_BARS = [0, 1, 2, 3];

/**
 * Composer mic button — click to toggle continuous dictation.
 *
 * Three visible states:
 *   idle       mic glyph, click to start
 *   starting   mic glyph, disabled while permission + model spin up
 *   listening  animated level meter, click to stop
 *
 * Disabled (with an explanatory tooltip) while a huddle owns the microphone
 * or while the speech model is still downloading — both are recoverable
 * conditions the user can act on, so they get a reason rather than a
 * silently dead button.
 */
export const ComposerDictationButton = React.memo(
  function ComposerDictationButton({
    dictation,
    disabled,
    onMouseDown,
  }: {
    dictation: UseDictationResult;
    disabled: boolean;
    onMouseDown: () => void;
  }) {
    const { phase, level, modelsReady, blockedByHuddle, error, toggle } =
      dictation;
    const isListening = phase === "listening";

    const unavailableReason = blockedByHuddle
      ? "In a huddle — the mic is in use"
      : !modelsReady
        ? "Downloading speech model…"
        : null;

    const label = isListening
      ? "Stop dictation"
      : (unavailableReason ?? error ?? "Dictate a message");

    return (
      <>
        <Tooltip disableHoverableContent>
          <TooltipTrigger asChild>
            <Button
              aria-label={label}
              aria-pressed={isListening}
              data-testid="composer-dictation-toggle"
              disabled={
                disabled || phase === "starting" || unavailableReason !== null
              }
              onClick={toggle}
              onMouseDown={onMouseDown}
              size="icon"
              type="button"
              variant={isListening ? "secondary" : "ghost"}
            >
              {isListening ? (
                <span
                  aria-hidden="true"
                  className="flex h-4 items-end justify-center gap-[2px]"
                >
                  {METER_BARS.map((bar) => (
                    <span
                      className="w-[2px] rounded-full bg-current transition-[height] duration-75"
                      key={bar}
                      style={{
                        // Bars light up in sequence as the level bucket rises,
                        // so a silent mic still shows a visible resting state.
                        height: `${level > bar ? 6 + bar * 3 : 3}px`,
                      }}
                    />
                  ))}
                </span>
              ) : unavailableReason !== null ? (
                <MicOff />
              ) : (
                <Mic />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
        {/*
          Dictation state is conveyed visually by the icon swap. Screen readers
          get it here instead: aria-pressed alone is announced only when the
          button has focus, and dictation is normally started then left alone
          while the user speaks.
        */}
        <span aria-live="polite" className="sr-only">
          {isListening ? "Dictation on, listening" : ""}
        </span>
      </>
    );
  },
);
