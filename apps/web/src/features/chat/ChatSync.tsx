import { topics, type ConversationSummary, type Message, type ServerEvent } from "@lumio/shared";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { usePresenceStore } from "@/features/presence/presence-store";
import { realtime, useRealtime } from "@/lib/realtime";
import { platform } from "@/platform";
import { addCreatedMessage, chatKeys, fetchConversations, replaceMessage } from "./chat-api";
import { isConversationVisible, useChatStore } from "./chat-store";
import { plainText } from "./plain-text";

/** People notice DMs and mentions; channel chatter only shows as bold in the sidebar. */
export function badgeCount(conversations: readonly ConversationSummary[]): number {
  return conversations.reduce((total, entry) => total + (entry.kind === "dm" ? entry.unread : entry.mentions), 0);
}

function updateSummary(queryClient: QueryClient, conversationId: string, update: (entry: ConversationSummary) => ConversationSummary): boolean {
  let found = false;
  queryClient.setQueryData<ConversationSummary[]>(chatKeys.conversations, (list) =>
    list?.map((entry) => {
      if (entry.id !== conversationId) {
        return entry;
      }
      found = true;
      return update(entry);
    }),
  );
  return found;
}

function onMessageCreated(queryClient: QueryClient, message: Message, me: string): void {
  const mine = message.author.id === me;
  if (mine && message.clientId) {
    useChatStore.getState().resolvePending(message.clientId);
  }
  if (message.author.id) {
    useChatStore.getState().clearTyping(message.conversationId, message.author.id);
  }
  addCreatedMessage(queryClient, message);

  const visible = isConversationVisible(message.conversationId);
  const mentionsMe = message.mentions.some((mention) => mention.id === me);
  const counts = !mine && !visible;
  let summary: ConversationSummary | undefined;
  const known = updateSummary(queryClient, message.conversationId, (entry) => {
    summary = entry;
    return {
      ...entry,
      lastMessageAt: message.createdAt,
      unread: counts && message.parentId === null ? entry.unread + 1 : entry.unread,
      mentions: counts && mentionsMe ? entry.mentions + 1 : entry.mentions,
    };
  });
  if (!known) {
    void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
  }

  // System notification for a DM while the app is in the background (mentions come as notifications).
  const dnd = usePresenceStore.getState().byUser[me]?.status === "dnd";
  if (!mine && summary?.kind === "dm" && document.visibilityState === "hidden" && !dnd && !mentionsMe) {
    platform().notify({
      title: message.author.name,
      body: message.kind === "call" ? "Calling you" : plainText(message) || "Sent a file",
      tag: `dm-${message.conversationId}`,
      onClick: () => window.location.assign(`/chat/${message.conversationId}`),
    });
  }
}

/** Subscriptions are confirmed one by one; the list is reloaded once after a batch of them. */
const CATCH_UP_DELAY_MS = 250;
let listReload: number | undefined;

/**
 * A message sent after a conversation was loaded but before its subscription took effect is never pushed, so
 * look again once the server confirms the subscription.
 */
function onSubscribed(queryClient: QueryClient, topic: string): void {
  const conversationId = /^conv:(.+)$/.exec(topic)?.[1];
  if (!conversationId) {
    return;
  }
  void queryClient.invalidateQueries({ queryKey: chatKeys.messages(conversationId) });
  window.clearTimeout(listReload);
  listReload = window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: chatKeys.conversations }), CATCH_UP_DELAY_MS);
}

function handle(queryClient: QueryClient, event: ServerEvent, me: string): void {
  switch (event.type) {
    case "subscribed":
      onSubscribed(queryClient, event.topic);
      return;
    case "message.created":
      onMessageCreated(queryClient, event.message, me);
      return;
    case "message.updated":
      replaceMessage(queryClient, event.message);
      return;
    case "typing":
      if (event.userId !== me) {
        useChatStore.getState().setTyping(event.conversationId, event.userId);
      }
      return;
    case "conversation.added":
      void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
      return;
    case "conversation.removed":
      void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
      void queryClient.invalidateQueries({ queryKey: chatKeys.detail(event.conversationId) });
      return;
    case "conversation.updated":
      void queryClient.invalidateQueries({ queryKey: chatKeys.detail(event.conversationId) });
      void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
      return;
    case "conversation.read":
      updateSummary(queryClient, event.conversationId, (entry) => ({ ...entry, unread: 0, mentions: 0 }));
      return;
    default:
      return;
  }
}

/**
 * Keeps chat caches live from the app socket: new and changed messages, typing, unread counts and
 * membership. Mounted once for anyone with a session; account holders also follow every conversation.
 */
export function ChatSync({ userId, followAll }: { userId: string; followAll: boolean }) {
  const queryClient = useQueryClient();
  const conversations = useQuery({ queryKey: chatKeys.conversations, queryFn: fetchConversations, enabled: followAll });

  useRealtime(null, (event) => handle(queryClient, event, userId));

  // Anything missed while the socket was down is refetched.
  useEffect(
    () =>
      realtime.onOpen(() => {
        void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
        void queryClient.invalidateQueries({ queryKey: ["messages"] });
      }),
    [queryClient],
  );

  // Sorted, so that the list changing order does not drop and remake every subscription.
  const ids = useMemo(() => (conversations.data ?? []).map((entry) => entry.id).sort().join(","), [conversations.data]);
  useEffect(() => {
    if (!ids) {
      return;
    }
    const unsubscribes = ids.split(",").map((id) => realtime.subscribe(topics.conversation(id)));
    return () => {
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }
    };
  }, [ids]);

  const badge = badgeCount(conversations.data ?? []);
  useEffect(() => {
    platform().setBadge(badge);
  }, [badge]);

  return null;
}
