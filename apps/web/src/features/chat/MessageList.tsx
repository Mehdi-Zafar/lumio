import type { ConversationMember, Message } from "@lumio/shared";
import { Button, Spinner } from "@lumio/ui";
import { ArrowDown } from "lucide-react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { useChatStore } from "./chat-store";
import { MessageItem, PendingItem } from "./MessageItem";
import { useSendMessage, useTimeline } from "./use-timeline";

const GROUP_WINDOW_MS = 5 * 60 * 1000;
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });

function dayLabel(date: Date): string {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return dayFormat.format(date);
}

function isGrouped(previous: Message | undefined, message: Message): boolean {
  return (
    previous !== undefined &&
    previous.kind === "text" &&
    message.kind === "text" &&
    previous.author.id === message.author.id &&
    previous.author.name === message.author.name &&
    new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() < GROUP_WINDOW_MS &&
    new Date(message.createdAt).toDateString() === new Date(previous.createdAt).toDateString()
  );
}

type Props = {
  conversationId: string;
  /** Show a thread's replies instead of the main timeline. */
  thread: string | null;
  /** Open around this message (from search or a notification) and highlight it. */
  anchor: string | null;
  me: string | null;
  myName: string;
  members: ReadonlyMap<string, ConversationMember>;
  canPost: boolean;
  onOpenThread: ((messageId: string) => void) | null;
  onJumpToLatest: () => void;
  /** Reported as the reader reaches or leaves the newest message. */
  onAtBottom: (atBottom: boolean) => void;
  /** Shown above the first message (the thread's parent, or the start of a conversation). */
  intro?: ReactNode;
  emptyText: string;
};

export function MessageList({
  conversationId,
  thread,
  anchor,
  me,
  myName,
  members,
  canPost,
  onOpenThread,
  onJumpToLatest,
  onAtBottom,
  intro,
  emptyText,
}: Props) {
  const timeline = useTimeline(conversationId, thread, anchor);
  const { retry } = useSendMessage(conversationId);
  const pending = useChatStore(
    useShallow((state) =>
      state.pending.filter((entry) => entry.conversationId === conversationId && entry.parentId === thread),
    ),
  );
  const scroller = useRef<HTMLDivElement>(null);
  const topSentinel = useRef<HTMLDivElement>(null);
  const bottomSentinel = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(anchor);
  const anchored = useRef(false);

  const messages = useMemo(() => timeline.data?.pages.flatMap((page) => page.messages) ?? [], [timeline.data]);
  const firstId = messages[0]?.id;
  const lastId = messages.at(-1)?.id;
  const live = !timeline.hasNextPage;

  // Keep the reading position when older messages are added above.
  const heightBefore = useRef(0);
  const firstBefore = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) {
      return;
    }
    if (firstBefore.current && firstId !== firstBefore.current) {
      element.scrollTop += element.scrollHeight - heightBefore.current;
    }
    firstBefore.current = firstId;
    heightBefore.current = element.scrollHeight;
  });

  const scrollToBottom = useCallback((smooth: boolean) => {
    const element = scroller.current;
    if (element) {
      element.scrollTo({ top: element.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    }
  }, []);

  // First load: go to the anchor (highlighted) or to the newest message.
  useLayoutEffect(() => {
    if (!timeline.data || anchored.current) {
      return;
    }
    anchored.current = true;
    if (anchor) {
      document.getElementById(`message-${anchor}`)?.scrollIntoView({ block: "center" });
      return;
    }
    scrollToBottom(false);
  }, [timeline.data, anchor, scrollToBottom]);

  // New messages (or my own pending one) keep the view pinned to the bottom if it was there.
  const pendingCount = pending.length;
  useLayoutEffect(() => {
    if (anchored.current && atBottom.current && live) {
      scrollToBottom(false);
    } else if (!atBottom.current) {
      setShowJump(true);
    }
  }, [lastId, pendingCount, live, scrollToBottom]);

  useEffect(() => {
    if (!highlight) {
      return;
    }
    const timer = window.setTimeout(() => setHighlight(null), 4000);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  // Load older and newer pages as the sentinels scroll into view.
  const { fetchPreviousPage, fetchNextPage, hasPreviousPage, hasNextPage, isFetchingPreviousPage, isFetchingNextPage } = timeline;
  useEffect(() => {
    const root = scroller.current;
    if (!root) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || !anchored.current) {
            continue;
          }
          if (entry.target === topSentinel.current && hasPreviousPage && !isFetchingPreviousPage) {
            void fetchPreviousPage();
          }
          if (entry.target === bottomSentinel.current && hasNextPage && !isFetchingNextPage) {
            void fetchNextPage();
          }
        }
      },
      { root, rootMargin: "400px 0px" },
    );
    if (topSentinel.current) observer.observe(topSentinel.current);
    if (bottomSentinel.current) observer.observe(bottomSentinel.current);
    return () => observer.disconnect();
  }, [fetchPreviousPage, fetchNextPage, hasPreviousPage, hasNextPage, isFetchingPreviousPage, isFetchingNextPage]);

  const onScroll = useCallback(() => {
    const element = scroller.current;
    if (!element) {
      return;
    }
    const bottom = element.scrollTop + element.clientHeight >= element.scrollHeight - 80;
    if (bottom !== atBottom.current) {
      atBottom.current = bottom;
      onAtBottom(bottom && live);
    }
    if (bottom && live) {
      setShowJump(false);
    }
  }, [onAtBottom, live]);

  useEffect(() => {
    onAtBottom(atBottom.current && live);
  }, [live, onAtBottom, lastId]);

  if (timeline.isPending) {
    return (
      <div role="status" className="grid flex-1 place-items-center text-muted">
        <span className="flex items-center gap-2 text-14">
          <Spinner /> Loading messages…
        </span>
      </div>
    );
  }
  if (timeline.isError) {
    return (
      <div role="alert" className="grid flex-1 place-items-center p-6 text-center">
        <div className="flex flex-col items-center gap-3">
          <p className="text-14 text-muted">{timeline.error.message || "Messages could not load."}</p>
          <Button size="sm" onClick={() => void timeline.refetch()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
        <div ref={topSentinel} aria-hidden className="h-px" />
        {isFetchingPreviousPage ? (
          <div className="flex justify-center py-2">
            <Spinner label="Loading older messages" className="text-muted" />
          </div>
        ) : null}
        {!hasPreviousPage ? intro : null}
        {messages.length === 0 && pending.length === 0 ? <p className="px-4 py-6 text-center text-14 text-muted">{emptyText}</p> : null}
        {/* The list is inside the log, since a role on the list itself would stop it being a list. */}
        <div role="log" aria-label={thread ? "Thread replies" : "Messages"}>
          <ol className="flex flex-col px-1">
            {messages.map((message, index) => {
              const previous = messages[index - 1];
              const newDay = !previous || new Date(previous.createdAt).toDateString() !== new Date(message.createdAt).toDateString();
              return (
                <Fragment key={message.id}>
                  {newDay ? (
                    <li className="my-3 flex items-center gap-3 px-3 text-12 font-semibold text-muted">
                      <span className="h-px flex-1 bg-line" />
                      {dayLabel(new Date(message.createdAt))}
                      <span className="h-px flex-1 bg-line" />
                    </li>
                  ) : null}
                  <MessageItem
                    message={message}
                    me={me}
                    grouped={!newDay && isGrouped(previous, message)}
                    members={members}
                    canPost={canPost}
                    highlighted={highlight === message.id}
                    onOpenThread={onOpenThread}
                  />
                </Fragment>
              );
            })}
            {live ? pending.map((entry) => <PendingItem key={entry.clientId} pending={entry} author={myName} onRetry={() => retry(entry)} />) : null}
          </ol>
        </div>
        {isFetchingNextPage ? (
          <div className="flex justify-center py-2">
            <Spinner label="Loading newer messages" className="text-muted" />
          </div>
        ) : null}
        <div ref={bottomSentinel} aria-hidden className="h-px" />
      </div>
      {showJump || !live ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <Button
            size="sm"
            variant="accent"
            className="pointer-events-auto shadow-float"
            icon={<ArrowDown aria-hidden className="size-4" />}
            onClick={() => {
              setShowJump(false);
              if (live) {
                scrollToBottom(true);
              } else {
                onJumpToLatest();
              }
            }}
          >
            Jump to latest
          </Button>
        </div>
      ) : null}
    </div>
  );
}
