/** Longest utterance we will read aloud; agents can post very long replies. */
const MAX_SPOKEN_CHARS = 600;

/**
 * Reduce a chat message to the part worth hearing.
 *
 * Read verbatim, an agent reply is unpleasant to listen to: fenced code,
 * URLs, and markdown punctuation all get spelled out. This strips the parts
 * that only make sense on screen and keeps the prose, deterministically — no
 * model call, so it stays instant and cannot invent or drop content.
 */
export function stripForSpeech(content: string): string {
  return (
    content
      // Fenced code blocks: unreadable aloud, and often the bulk of a reply.
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/~~~[\s\S]*?~~~/g, " ")
      // Inline code keeps its text — often a name worth hearing.
      .replace(/`([^`]*)`/g, "$1")
      // Images drop entirely; links keep their label, not the URL.
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      // Bare URLs read as noise.
      .replace(/https?:\/\/\S+/g, " ")
      // Nostr mention tokens (nostr:npub1…) are not words.
      .replace(/\bnostr:[a-z0-9]+\b/gi, " ")
      // Emphasis, headings, blockquotes, and list bullets are screen-only.
      .replace(/[*_~]{1,3}/g, "")
      .replace(/^\s{0,3}#{1,6}\s+/gm, "")
      .replace(/^\s{0,3}>\s?/gm, "")
      .replace(/^\s{0,3}[-*+]\s+/gm, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_SPOKEN_CHARS)
  );
}
