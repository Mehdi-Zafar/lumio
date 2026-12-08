import type { Attachment } from "@lumio/shared";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { addCreatedMessage, chatKeys, fetchPage, sendMessage, type PageParam } from "./chat-api";
import { useChatStore, type PendingMessage } from "./chat-store";

/**
 * A conversation timeline (or a thread) as a two-way infinite list: older pages load upward; when opened
 * around an older message (from search), newer pages load downward until it reaches the present, after which
 * live messages are appended by ChatSync.
 */
export function useTimeline(conversationId: string, thread: string | null, anchor: string | null) {
  const initial = (anchor ? { around: anchor } : undefined) as PageParam;
  return useInfiniteQuery({
    queryKey: chatKeys.timeline(conversationId, thread, anchor),
    queryFn: ({ pageParam }) => fetchPage(conversationId, thread, pageParam),
    initialPageParam: initial,
    getPreviousPageParam: (first): PageParam | null => {
      const oldest = first.messages[0];
      return first.hasMoreBefore && oldest ? { before: oldest.id } : null;
    },
    getNextPageParam: (last): PageParam | null => {
      const newest = last.messages.at(-1);
      return last.hasMoreAfter && newest ? { after: newest.id } : null;
    },
    // Kept fresh by the socket; refetched after a reconnect.
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** Sends with an optimistic "sending…" copy that is swapped for the stored message, or marked failed. */
export function useSendMessage(conversationId: string) {
  const queryClient = useQueryClient();

  const deliver = useCallback(
    async (pending: PendingMessage) => {
      try {
        const stored = await sendMessage(conversationId, {
          body: pending.body,
          attachmentIds: pending.attachments.map((attachment) => attachment.id),
          clientId: pending.clientId,
          ...(pending.parentId ? { parentId: pending.parentId } : {}),
        });
        addCreatedMessage(queryClient, stored);
        useChatStore.getState().resolvePending(pending.clientId);
      } catch (error) {
        useChatStore.getState().failPending(pending.clientId);
        toast(error instanceof ApiError ? error.message : "Your message was not sent.", "warning");
      }
    },
    [conversationId, queryClient],
  );

  const send = useCallback(
    (input: { body: string; parentId: string | null; attachments: Attachment[]; mentions: Array<{ id: string; name: string }> }) => {
      const pending: PendingMessage = {
        clientId: crypto.randomUUID(),
        conversationId,
        parentId: input.parentId,
        body: input.body,
        mentions: input.mentions,
        attachments: input.attachments,
        createdAt: new Date().toISOString(),
        failed: false,
      };
      useChatStore.getState().addPending(pending);
      void deliver(pending);
    },
    [conversationId, deliver],
  );

  const retry = useCallback(
    (pending: PendingMessage) => {
      useChatStore.getState().retryPending(pending.clientId);
      void deliver(pending);
    },
    [deliver],
  );

  return { send, retry };
}
