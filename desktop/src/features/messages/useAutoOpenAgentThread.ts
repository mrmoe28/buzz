import * as React from "react";

import { useIsHuddleTranscript } from "@/features/channels/ui/useHuddleChannelMessages";
import { useChannelMessagesQuery } from "@/features/messages/hooks";
import {
  getThreadReference,
  isBroadcastReply,
} from "@/features/messages/lib/threading";
import { useIdentityQuery } from "@/shared/api/hooks";
import type { Channel } from "@/shared/api/types";

/**
 * Pops the thread panel open when someone else's reply lands in a thread of the
 * channel you are already looking at.
 *
 * Agents answer in threads, so without this a reply from an agent shows up only
 * as a "1 reply" affordance under the message you sent — easy to miss while you
 * are sitting in the channel waiting for it.
 *
 * Deliberately conservative, because yanking a panel open is disruptive:
 * - Never fires for messages that already existed when you arrived. Each
 *   channel gets a high-water mark on first load, so history stays quiet.
 * - Never steals focus from a thread you already have open.
 * - Ignores your own replies — those already open the panel optimistically.
 * - Ignores broadcast replies, which are not real thread participation.
 * - Stays out of Huddle transcripts, which run their own thread isolation.
 *
 * Sources its own messages and identity instead of taking them as arguments:
 * the query is keyed by channel, so it shares ChannelScreen's cache entry
 * rather than issuing a second fetch.
 */
export function useAutoOpenAgentThread(args: {
  activeChannel: Channel | null;
  openThreadHeadId: string | null;
  setOpenThreadHeadId: (threadHeadId: string | null) => void;
}): void {
  const { activeChannel, openThreadHeadId, setOpenThreadHeadId } = args;
  const activeChannelId = activeChannel?.id ?? null;
  const messages = useChannelMessagesQuery(activeChannel).data;
  const currentPubkey = useIdentityQuery().data?.pubkey;
  const isHuddleTranscript = useIsHuddleTranscript(activeChannelId);

  // Newest createdAt already accounted for, per channel. A missing entry means
  // this channel has not been seeded yet — that batch only sets the mark.
  const highWaterMarkRef = React.useRef<{
    channelId: string | null;
    createdAt: number;
  } | null>(null);

  // Read through refs so the effect keys off `messages` alone. Otherwise
  // opening a thread would re-run it and immediately re-open the next one.
  const openThreadHeadIdRef = React.useRef(openThreadHeadId);
  openThreadHeadIdRef.current = openThreadHeadId;
  const setOpenThreadHeadIdRef = React.useRef(setOpenThreadHeadId);
  setOpenThreadHeadIdRef.current = setOpenThreadHeadId;

  React.useEffect(() => {
    if (!activeChannelId || !messages) return;

    const mark = highWaterMarkRef.current;
    const newestCreatedAt = messages.reduce(
      (newest, message) => Math.max(newest, message.created_at),
      0,
    );

    // First sight of this channel: remember where we came in, open nothing.
    if (!mark || mark.channelId !== activeChannelId) {
      highWaterMarkRef.current = {
        channelId: activeChannelId,
        createdAt: newestCreatedAt,
      };
      return;
    }

    const since = mark.createdAt;
    highWaterMarkRef.current = {
      channelId: activeChannelId,
      createdAt: Math.max(since, newestCreatedAt),
    };

    if (isHuddleTranscript) return;
    // A thread is already open — leave the viewer where they are.
    if (openThreadHeadIdRef.current) return;

    let latest: { createdAt: number; rootId: string } | null = null;
    for (const message of messages) {
      if (message.created_at <= since) continue;
      if (message.pending) continue;
      if (currentPubkey && message.pubkey === currentPubkey) continue;
      if (isBroadcastReply(message.tags)) continue;

      const { parentId, rootId } = getThreadReference(message.tags);
      if (parentId === null || rootId === null) continue;

      if (!latest || message.created_at > latest.createdAt) {
        latest = { createdAt: message.created_at, rootId };
      }
    }

    if (latest) {
      setOpenThreadHeadIdRef.current(latest.rootId);
    }
  }, [activeChannelId, currentPubkey, isHuddleTranscript, messages]);
}
