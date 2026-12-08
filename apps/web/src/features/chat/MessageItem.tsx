import { CHAT_REACTIONS, type Attachment, type ConversationMember, type Message } from "@lumio/shared";
import { Avatar, Button, Chip, cn, tileColorClass } from "@lumio/ui";
import { Link } from "@tanstack/react-router";
import { Download, FileText, MessageSquare, MoreHorizontal, Phone, PhoneMissed, RotateCcw, SmilePlus } from "lucide-react";
import { DropdownMenu, Popover } from "radix-ui";
import { memo, useState, type KeyboardEvent, type ReactNode } from "react";
import { ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { platform } from "@/platform";
import { deleteMessage, editMessage, toggleReaction } from "./chat-api";
import type { PendingMessage } from "./chat-store";
import { Markdown } from "./Markdown";
import { bodyForEditing, encodeMentions, plainText } from "./plain-text";

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const fullFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "short" });

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

type Props = {
  message: Message;
  me: string | null;
  /** Same author within a few minutes: hide the avatar and name. */
  grouped: boolean;
  members: ReadonlyMap<string, ConversationMember>;
  canPost: boolean;
  highlighted: boolean;
  onOpenThread: ((messageId: string) => void) | null;
};

export const MessageItem = memo(function MessageItem({ message, me, grouped, members, canPost, highlighted, onOpenThread }: Props) {
  const [editing, setEditing] = useState(false);
  const mine = message.author.id !== null && message.author.id === me;
  const deleted = message.deletedAt !== null;
  const created = new Date(message.createdAt);

  return (
    <li
      id={`message-${message.id}`}
      data-testid="message"
      data-message-id={message.id}
      aria-label={`${message.author.name}, ${timeFormat.format(created)}`}
      // Focusable so a tap on a touch screen (no hover) brings up the message's toolbar.
      tabIndex={-1}
      className={cn(
        "group relative flex gap-3 rounded-card px-3 py-1 outline-none transition-colors transition-lumio hover:bg-raised/50 focus-within:bg-raised/50",
        !grouped && "mt-2 pt-2",
        highlighted && "bg-raised ring-2 ring-accent",
      )}
    >
      <div className="w-9 shrink-0">
        {grouped ? (
          <time
            dateTime={message.createdAt}
            className="invisible block pt-0.5 text-right text-12 text-muted group-hover:visible"
            title={fullFormat.format(created)}
          >
            {timeFormat.format(created)}
          </time>
        ) : (
          <Avatar name={message.author.name} size="sm" className={cn("size-9", tileColorClass(message.author.id ?? message.author.name))} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {grouped ? null : (
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-14 font-semibold">{message.author.name}</span>
            {message.author.isGuest ? <Chip className="px-1.5 py-0 text-12 text-muted">Guest</Chip> : null}
            <time dateTime={message.createdAt} className="text-12 text-muted" title={fullFormat.format(created)}>
              {timeFormat.format(created)}
            </time>
          </div>
        )}
        {deleted ? (
          <p className="text-14 italic text-muted">This message was deleted.</p>
        ) : message.kind === "call" ? (
          <CallCard message={message} me={me} />
        ) : editing ? (
          <EditBox message={message} onDone={() => setEditing(false)} />
        ) : (
          <>
            {message.body ? <Markdown message={message} me={me} /> : null}
            {message.editedAt ? <span className="text-12 text-muted"> (edited)</span> : null}
          </>
        )}
        {message.attachments.length > 0 ? <Attachments attachments={message.attachments} /> : null}
        {message.reactions.length > 0 ? (
          <Reactions message={message} me={me} members={members} canReact={canPost} />
        ) : null}
        {onOpenThread && message.replyCount > 0 ? (
          <button
            type="button"
            className="mt-1 inline-flex min-h-8 items-center gap-1.5 rounded-[8px] px-1.5 text-13 font-semibold text-accent-text hover:bg-raised"
            onClick={() => onOpenThread(message.id)}
          >
            <MessageSquare aria-hidden className="size-3.5" />
            {message.replyCount === 1 ? "1 reply" : `${message.replyCount} replies`}
          </button>
        ) : null}
      </div>
      {deleted || editing || message.kind === "call" ? null : (
        <Toolbar
          message={message}
          mine={mine}
          me={me}
          canPost={canPost}
          onOpenThread={onOpenThread}
          onEdit={() => setEditing(true)}
        />
      )}
    </li>
  );
});

function Toolbar({
  message,
  mine,
  me,
  canPost,
  onOpenThread,
  onEdit,
}: {
  message: Message;
  mine: boolean;
  me: string | null;
  canPost: boolean;
  onOpenThread: ((messageId: string) => void) | null;
  onEdit: () => void;
}) {
  const [reactOpen, setReactOpen] = useState(false);
  // Menus render in a portal, so keep the toolbar shown while one is open.
  const [menuOpen, setMenuOpen] = useState(false);
  const react = (emoji: string) => {
    const on = !message.reactions.some((entry) => entry.emoji === emoji && me !== null && entry.userIds.includes(me));
    toggleReaction(message.id, emoji, on).catch((error: unknown) =>
      toast(error instanceof ApiError ? error.message : "That reaction did not save.", "warning"),
    );
  };
  const itemClass =
    "flex min-h-11 cursor-default select-none items-center gap-3 rounded-[10px] px-3 text-14 outline-none data-[highlighted]:bg-raised";

  return (
    <div
      className={cn(
        "absolute -top-3 right-3 flex items-center gap-0.5 rounded-control border border-line bg-surface p-0.5 shadow-float",
        // Hidden toolbars ignore taps, so touching a message's corner focuses the message instead.
        "pointer-events-none opacity-0 transition-opacity transition-lumio",
        "group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100",
        (reactOpen || menuOpen) && "pointer-events-auto opacity-100",
      )}
    >
      {canPost ? (
        <Popover.Root open={reactOpen} onOpenChange={setReactOpen}>
          <Popover.Trigger asChild>
            <button type="button" aria-label="Add reaction" className="grid size-8 place-items-center rounded-[10px] text-muted hover:bg-raised hover:text-text">
              <SmilePlus aria-hidden className="size-4" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="top"
              align="end"
              sideOffset={6}
              aria-label="Reactions"
              className="lumio-fade z-50 grid grid-cols-6 gap-1 rounded-card border border-line bg-surface p-2 shadow-float"
            >
              {CHAT_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`React ${emoji}`}
                  className="grid size-10 place-items-center rounded-control text-18 hover:bg-raised"
                  onClick={() => {
                    react(emoji);
                    setReactOpen(false);
                  }}
                >
                  {emoji}
                </button>
              ))}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      ) : null}
      {onOpenThread && message.parentId === null ? (
        <button
          type="button"
          aria-label="Reply in thread"
          className="grid size-8 place-items-center rounded-[10px] text-muted hover:bg-raised hover:text-text"
          onClick={() => onOpenThread(message.id)}
        >
          <MessageSquare aria-hidden className="size-4" />
        </button>
      ) : null}
      <DropdownMenu.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenu.Trigger asChild>
          <button type="button" aria-label="Message actions" className="grid size-8 place-items-center rounded-[10px] text-muted hover:bg-raised hover:text-text">
            <MoreHorizontal aria-hidden className="size-4" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={6} className="lumio-fade z-50 min-w-48 rounded-card border border-line bg-surface p-1.5 text-text shadow-float">
            <DropdownMenu.Item className={itemClass} onSelect={() => void platform().copyText(plainText(message, 4000))}>
              Copy text
            </DropdownMenu.Item>
            {mine && canPost ? (
              <DropdownMenu.Item className={itemClass} onSelect={onEdit}>
                Edit message
              </DropdownMenu.Item>
            ) : null}
            {mine ? (
              <DropdownMenu.Item
                className={cn(itemClass, "text-danger")}
                onSelect={() =>
                  deleteMessage(message.id).catch((error: unknown) =>
                    toast(error instanceof ApiError ? error.message : "The message was not deleted.", "warning"),
                  )
                }
              >
                Delete message
              </DropdownMenu.Item>
            ) : null}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}

function EditBox({ message, onDone }: { message: Message; onDone: () => void }) {
  const [{ text: initial, mentions }] = useState(() => bodyForEditing(message));
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);

  async function save() {
    const trimmed = text.trim();
    if (!trimmed || trimmed === initial.trim()) {
      onDone();
      return;
    }
    setSaving(true);
    try {
      await editMessage(message.id, encodeMentions(trimmed, mentions));
      onDone();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : "The edit was not saved.", "warning");
      setSaving(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void save();
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onDone();
    }
  }

  return (
    <div className="mt-1 flex flex-col gap-2">
      <textarea
        aria-label="Edit message"
        // Focus on open so editing can start right away from the keyboard.
        autoFocus
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        rows={Math.min(8, Math.max(2, text.split("\n").length))}
        className="w-full resize-none rounded-control border border-accent bg-raised px-3 py-2 text-14 text-text"
      />
      <div className="flex gap-2">
        <Button size="sm" variant="accent" loading={saving} onClick={() => void save()}>
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <span className="self-center text-12 text-muted">Enter to save · Esc to cancel</span>
      </div>
    </div>
  );
}

function Reactions({
  message,
  me,
  members,
  canReact,
}: {
  message: Message;
  me: string | null;
  members: ReadonlyMap<string, ConversationMember>;
  canReact: boolean;
}) {
  return (
    <div className="mt-1 flex flex-wrap gap-1" aria-label="Reactions">
      {message.reactions.map((reaction) => {
        const mine = me !== null && reaction.userIds.includes(me);
        const names = reaction.userIds.map((id) => (id === me ? "You" : (members.get(id)?.name ?? "Someone")));
        return (
          <button
            key={reaction.emoji}
            type="button"
            disabled={!canReact}
            aria-pressed={mine}
            aria-label={`${reaction.emoji} ${reaction.userIds.length}, from ${names.join(", ")}`}
            title={names.join(", ")}
            className={cn(
              "inline-flex min-h-7 items-center gap-1 rounded-full border px-2 text-13 transition-colors transition-lumio",
              mine ? "border-accent bg-accent/15 text-accent-text" : "border-line bg-raised text-text hover:border-muted",
            )}
            onClick={() =>
              toggleReaction(message.id, reaction.emoji, !mine).catch((error: unknown) =>
                toast(error instanceof ApiError ? error.message : "That reaction did not save.", "warning"),
              )
            }
          >
            <span aria-hidden>{reaction.emoji}</span>
            <span aria-hidden className="font-semibold">
              {reaction.userIds.length}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Attachments({ attachments }: { attachments: readonly Attachment[] }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-2">
      {attachments.map((attachment) =>
        attachment.isImage ? (
          <a
            key={attachment.id}
            href={`/api/files/${attachment.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="block overflow-hidden rounded-card border border-line"
          >
            <img
              src={`/api/files/${attachment.id}`}
              alt={attachment.name}
              loading="lazy"
              className="max-h-64 max-w-full bg-raised object-contain sm:max-w-sm"
            />
          </a>
        ) : (
          <a
            key={attachment.id}
            href={`/api/files/${attachment.id}?download=1`}
            className="flex min-h-12 max-w-xs items-center gap-3 rounded-card border border-line bg-raised px-3 py-2 hover:border-muted"
          >
            <FileText aria-hidden className="size-5 shrink-0 text-accent-text" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-14 font-medium">{attachment.name}</span>
              <span className="block text-12 text-muted">{formatSize(attachment.size)}</span>
            </span>
            <Download aria-label="Download" className="size-4 shrink-0 text-muted" />
          </a>
        ),
      )}
    </div>
  );
}

function CallCard({ message, me }: { message: Message; me: string | null }) {
  const call = message.call;
  if (!call) {
    return <p className="text-14 text-muted">Call</p>;
  }
  const live = call.status === "ringing" || call.status === "active";
  const missed = call.status === "missed" || call.status === "cancelled";
  let text: ReactNode;
  if (live) {
    text = call.status === "ringing" ? "Calling…" : "Call in progress";
  } else if (missed) {
    text = call.callerId === me ? "No answer" : "Missed call";
  } else {
    text = call.durationSeconds !== null ? `Call ended · ${formatDuration(call.durationSeconds)}` : "Call ended";
  }
  return (
    <div
      data-testid="call-card"
      data-status={call.status}
      className={cn(
        "mt-1 inline-flex min-h-12 items-center gap-3 rounded-card border bg-raised px-3 py-2",
        live ? "border-teal" : missed ? "border-danger" : "border-line",
      )}
    >
      {missed ? (
        <PhoneMissed aria-hidden className="size-5 text-danger" />
      ) : (
        <Phone aria-hidden className={cn("size-5", live ? "text-teal" : "text-muted")} />
      )}
      <span className="text-14 font-medium">{text}</span>
      {live ? (
        <Link
          to="/m/$code"
          params={{ code: call.meetingCode }}
          search={{ autojoin: true }}
          className="inline-flex min-h-9 items-center rounded-control bg-teal px-3 text-13 font-semibold text-bg"
        >
          Join
        </Link>
      ) : null}
    </div>
  );
}

/** The optimistic copy of a message that is still being sent (or failed). */
export function PendingItem({ pending, author, onRetry }: { pending: PendingMessage; author: string; onRetry: () => void }) {
  return (
    <li data-testid="pending-message" className="flex gap-3 px-3 py-1 opacity-70">
      <div className="w-9 shrink-0" />
      <div className="min-w-0 flex-1">
        {pending.body ? <Markdown message={pending} me={null} /> : null}
        {pending.attachments.length > 0 ? <Attachments attachments={pending.attachments} /> : null}
        {pending.failed ? (
          <button type="button" onClick={onRetry} className="mt-1 inline-flex min-h-8 items-center gap-1.5 text-13 font-semibold text-danger">
            <RotateCcw aria-hidden className="size-3.5" /> Not sent. Retry
          </button>
        ) : (
          <span className="text-12 text-muted" aria-label={`${author}: sending`}>
            Sending…
          </span>
        )}
      </div>
    </li>
  );
}
