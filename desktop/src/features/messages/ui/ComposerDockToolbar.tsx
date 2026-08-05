import { type ComponentProps, useCallback, useEffect, useRef } from "react";

import { useDictation } from "@/features/messages/lib/useDictation";
import { MessageComposerToolbar } from "@/features/messages/ui/MessageComposerToolbar";

type ComposerDockToolbarProps = Omit<
  ComponentProps<typeof MessageComposerToolbar>,
  "dictation"
> & {
  layoutMode: "dock" | "standalone";
};

/**
 * Keeps the composer dock's total height stable by trading a quiet-state spacer
 * for the equal-height activity rail outside the composer.
 *
 * Also owns the dictation session. This lives here rather than in
 * `MessageComposer` because everything dictation needs — the editor to insert
 * into, and `isSending` to know when to stop — already arrives here as toolbar
 * props, so the composer needs no wiring at all.
 */
export function ComposerDockToolbar({
  layoutMode,
  ...toolbarProps
}: ComposerDockToolbarProps) {
  const { editor, isSending } = toolbarProps;

  // Each transcript is a complete utterance decoded on a silence boundary, so
  // it is appended at the caret rather than replacing earlier text. The editor
  // is never disabled while listening — typing and dictation stay mixable.
  const insertTranscript = useCallback(
    (text: string) => {
      if (!editor) return;
      const { from } = editor.state.selection;
      const previousChar = editor.state.doc.textBetween(
        Math.max(0, from - 1),
        from,
        "\n",
        " ",
      );
      const needsSpace = previousChar.length > 0 && !/\s/.test(previousChar);
      editor
        .chain()
        .focus()
        .insertContent(needsSpace ? ` ${text}` : text)
        .run();
    },
    [editor],
  );

  const dictation = useDictation(insertTranscript);

  // Sending ends the session. Leaving the mic open would let the next utterance
  // land in an emptied composer the user is no longer looking at, and every
  // reference dictation implementation stops on send.
  const dictationStop = dictation.stop;
  const wasSendingRef = useRef(false);
  useEffect(() => {
    if (isSending && !wasSendingRef.current) dictationStop();
    wasSendingRef.current = isSending;
  }, [isSending, dictationStop]);

  return (
    <>
      {layoutMode === "dock" ? (
        <div
          aria-hidden="true"
          className="composer-dock-quiet-spacer shrink-0"
        />
      ) : null}
      <MessageComposerToolbar {...toolbarProps} dictation={dictation} />
    </>
  );
}
