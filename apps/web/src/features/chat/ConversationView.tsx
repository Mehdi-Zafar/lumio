import type { ConversationDetail, ConversationMember, ConversationSummary, Message } from "@lumio/shared";
import { Button, Spinner } from "@lumio/ui";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { chatKeys, fetchDetail, markRead } from "./chat-api";
import { useChatStore } from "./chat-store";
import { Composer } from "./Composer";
import { MessageItem } from "./MessageItem";
import { MessageList } from "./MessageList";
import { TypingIndicator } from "./TypingIndicator";

export function useConversationDetail(conversationId: string) {
  return useQuery({ queryKey: chatKeys.detail(conversationId), queryFn: () => fetchDetail(conversationId) });
}

/** Marks the conversation read while its newest message is on screen and the tab is visible. */
function useMarkRead(conversationId: string, atBottom: boolean, summary: ConversationSummary | undefined) {
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  const marked = useRef<string | null>(null);

  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  const unread = (summary?.unread ?? 0) + (summary?.mentions ?? 0);
  const marker = `${summary?.lastMessageAt ?? "none"}:${unread}`;
  useEffect(() => {
    if (!atBottom || !visible) {
      return;
    }
    if (marked.current === marker && unread === 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      marked.current = marker;
      void markRead(conversationId).catch(() => undefined);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [atBottom, visible, marker, unread, conversationId]);
}

type Props = {
  conversationId: string;
  me: string | null;
  myName: string;
  /** Live summary from the sidebar list (account holders); falls back to the detail query. */
  summary: ConversationSummary | undefined;
  anchor: string | null;
  thread: string | null;
  onThreadChange: (thread: string | null) => void;
  onJumpToLatest: () => void;
  /** "page": thread opens beside the timeline on wide screens. "panel": thread replaces it (in-call panel). */
  variant: "page" | "panel";
  header?: ReactNode;
  wideThread?: boolean;
};

function placeholderFor(summary: ConversationSummary | undefined): string {
  if (!summary) return "Write a message";
  if (summary.kind === "channel") return `Message #${summary.title}`;
  if (summary.kind === "dm") return `Message ${summary.title}`;
  return "Message everyone";
}

/** One conversation: timeline, typing indicator and composer, plus its thread view. */
export function ConversationView({
  conversationId,
  me,
  myName,
  summary,
  anchor,
  thread,
  onThreadChange,
  onJumpToLatest,
  variant,
  header,
  wideThread = false,
}: Props) {
  const detail = useConversationDetail(conversationId);
  const [atBottom, setAtBottom] = useState(true);
  const current = summary ?? detail.data?.conversation;
  const members = useMemo(
    () => new Map<string, ConversationMember>((detail.data?.members ?? []).map((member) => [member.id, member])),
    [detail.data?.members],
  );

  useEffect(() => useChatStore.getState().show(conversationId), [conversationId]);
  useMarkRead(conversationId, atBottom, current);
  const onAtBottom = useCallback((value: boolean) => setAtBottom(value), []);

  if (detail.isPending) {
    return (
      <div role="status" className="grid flex-1 place-items-center text-muted">
        <span className="flex items-center gap-2 text-14">
          <Spinner /> Loading conversation…
        </span>
      </div>
    );
  }
  if (detail.isError) {
    return (
      <div role="alert" className="grid flex-1 place-items-center p-6 text-center">
        <div className="flex max-w-xs flex-col items-center gap-3">
          <p className="text-14 text-muted">{detail.error.message}</p>
          <Button size="sm" onClick={() => void detail.refetch()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const info = detail.data;
  const canPost = current?.canPost ?? info.conversation.canPost;
  const blockedReason = current?.postBlockedReason ?? info.conversation.postBlockedReason;
  const threadOpen = thread !== null;
  const showMain = variant === "page" ? !threadOpen || wideThread : !threadOpen;

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {showMain ? (
        <section aria-label={info.conversation.title} className="flex min-h-0 min-w-0 flex-1 flex-col">
          {header}
          <MessageList
            key={`${conversationId}:${anchor ?? "latest"}`}
            conversationId={conversationId}
            thread={null}
            anchor={anchor}
            me={me}
            myName={myName}
            members={members}
            canPost={canPost}
            onOpenThread={onThreadChange}
            onJumpToLatest={onJumpToLatest}
            onAtBottom={onAtBottom}
            emptyText={emptyTextFor(info)}
          />
          <TypingIndicator conversationId={conversationId} members={members} />
          <Composer
            key={conversationId}
            conversationId={conversationId}
            parentId={null}
            placeholder={placeholderFor(current)}
            me={me}
            members={info.members}
            canPost={canPost}
            blockedReason={blockedReason}
            autoFocus={variant === "page"}
          />
        </section>
      ) : null}
      {threadOpen ? (
        <ThreadView
          conversationId={conversationId}
          thread={thread}
          me={me}
          myName={myName}
          members={members}
          memberList={info.members}
          canPost={canPost}
          blockedReason={blockedReason}
          beside={variant === "page" && wideThread}
          onClose={() => onThreadChange(null)}
        />
      ) : null}
    </div>
  );
}

function emptyTextFor(info: ConversationDetail): string {
  if (info.conversation.kind === "dm") return `This is the start of your conversation with ${info.conversation.title}.`;
  if (info.conversation.kind === "channel") return `This is the start of #${info.conversation.title}. Say hello.`;
  return "No messages yet. Messages stay here after the call.";
}

function ThreadView({
  conversationId,
  thread,
  me,
  myName,
  members,
  memberList,
  canPost,
  blockedReason,
  beside,
  onClose,
}: {
  conversationId: string;
  thread: string;
  me: string | null;
  myName: string;
  members: ReadonlyMap<string, ConversationMember>;
  memberList: readonly ConversationMember[];
  canPost: boolean;
  blockedReason: string | null;
  beside: boolean;
  onClose: () => void;
}) {
  const parent = useQuery({
    queryKey: chatKeys.threadParent(conversationId, thread),
    queryFn: async () => (await api<{ message: Message }>(`/conversations/${conversationId}/messages/${thread}`)).message,
  });
  const noop = useCallback(() => undefined, []);

  return (
    <aside
      aria-label="Thread"
      className={
        beside
          ? "flex min-h-0 w-[380px] shrink-0 flex-col border-l border-line"
          : "flex min-h-0 min-w-0 flex-1 flex-col"
      }
    >
      <header className="flex min-h-14 items-center gap-2 border-b border-line px-3">
        {beside ? null : (
          <Button size="sm" variant="ghost" aria-label="Back to conversation" icon={<ArrowLeft aria-hidden className="size-4" />} onClick={onClose} />
        )}
        <h2 className="flex-1 font-display text-16 font-semibold">Thread</h2>
        {beside ? <Button size="sm" variant="ghost" aria-label="Close thread" icon={<X aria-hidden className="size-4" />} onClick={onClose} /> : null}
      </header>
      <MessageList
        key={thread}
        conversationId={conversationId}
        thread={thread}
        anchor={null}
        me={me}
        myName={myName}
        members={members}
        canPost={canPost}
        onOpenThread={null}
        onJumpToLatest={noop}
        onAtBottom={noop}
        intro={
          parent.data ? (
            <ol className="border-b border-line pb-2">
              <MessageItem message={parent.data} me={me} grouped={false} members={members} canPost={canPost} highlighted={false} onOpenThread={null} />
            </ol>
          ) : null
        }
        emptyText="No replies yet."
      />
      <TypingIndicator conversationId={conversationId} members={members} />
      <Composer
        key={thread}
        conversationId={conversationId}
        parentId={thread}
        placeholder="Reply in thread"
        me={me}
        members={memberList}
        canPost={canPost}
        blockedReason={blockedReason}
        autoFocus
      />
    </aside>
  );
}
