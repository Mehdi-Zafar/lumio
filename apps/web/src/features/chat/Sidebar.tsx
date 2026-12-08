import type { ConversationSummary } from "@lumio/shared";
import { Button, cn, Spinner } from "@lumio/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { BellRing, Compass, Plus, Search, Users, Video } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { NotificationsMenu } from "@/features/notifications/NotificationsMenu";
import { PresenceDot } from "@/features/presence/PresenceDot";
import { useFollowPresence } from "@/features/presence/presence-store";
import { StatusMenu } from "@/features/presence/StatusMenu";
import { platform } from "@/platform";
import { chatKeys, fetchConversations } from "./chat-api";
import { BrowseChannelsDialog, ChannelIcon, NewChannelDialog, NewMessageDialog, useContacts } from "./dialogs";

const meetingDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const MEETINGS_SHOWN = 8;

export function useConversations() {
  return useQuery({ queryKey: chatKeys.conversations, queryFn: fetchConversations });
}

/** Workspace navigation: channels, DMs and recent meeting chats, with unread state. */
export function Sidebar({ userId, name, activeId }: { userId: string; name: string; activeId: string | null }) {
  const conversations = useConversations();
  const contacts = useContacts();
  const [dialog, setDialog] = useState<"dm" | "channel" | "browse" | null>(null);
  const [allMeetings, setAllMeetings] = useState(false);

  const list = conversations.data ?? [];
  const channels = list.filter((entry) => entry.kind === "channel").sort((a, b) => a.title.localeCompare(b.title));
  const dms = list.filter((entry) => entry.kind === "dm");
  const meetings = list.filter((entry) => entry.kind === "meeting");
  useFollowPresence([...dms.flatMap((entry) => (entry.peer ? [entry.peer.id] : [])), ...(contacts.data ?? []).map((entry) => entry.id), userId]);

  return (
    <nav aria-label="Chat" className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex items-center gap-1 px-3 pb-2 pt-3">
        <Link to="/" className="mr-auto px-1 font-display text-22 text-accent-text">
          Lumio
        </Link>
        <NotificationsMenu />
        <StatusMenu userId={userId} name={name} />
      </div>
      <SearchBox />
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <ul className="flex flex-col">
          <li>
            <NavLink to="/chat/contacts" icon={<Users aria-hidden className="size-4" />} label="Contacts" />
          </li>
        </ul>
        {conversations.isPending ? (
          <div className="flex justify-center py-6">
            <Spinner label="Loading conversations" className="text-muted" />
          </div>
        ) : null}
        {conversations.isError ? (
          <p role="alert" className="px-3 py-4 text-13 text-muted">
            Conversations could not load.{" "}
            <button type="button" className="font-semibold text-accent-text underline" onClick={() => void conversations.refetch()}>
              Try again
            </button>
          </p>
        ) : null}

        <Section title="Channels" actions={
          <>
            <IconButton label="Browse channels" onClick={() => setDialog("browse")}>
              <Compass aria-hidden className="size-4" />
            </IconButton>
            <IconButton label="New channel" onClick={() => setDialog("channel")}>
              <Plus aria-hidden className="size-4" />
            </IconButton>
          </>
        }>
          {channels.map((entry) => (
            <ConversationLink key={entry.id} entry={entry} active={entry.id === activeId} icon={<ChannelIcon isPrivate={entry.isPrivate} className="size-4 shrink-0 text-muted" />} />
          ))}
          {conversations.isSuccess && channels.length === 0 ? <Empty>Create a channel for a team or topic.</Empty> : null}
        </Section>

        <Section title="Direct messages" actions={
          <IconButton label="New message" onClick={() => setDialog("dm")}>
            <Plus aria-hidden className="size-4" />
          </IconButton>
        }>
          {dms.map((entry) => (
            <ConversationLink
              key={entry.id}
              entry={entry}
              active={entry.id === activeId}
              icon={entry.peer ? <PresenceDot userId={entry.peer.id} className="mx-0.75" /> : <span className="size-4" />}
            />
          ))}
          {conversations.isSuccess && dms.length === 0 ? <Empty>Message a contact to start a conversation.</Empty> : null}
        </Section>

        <Section title="Meetings">
          {(allMeetings ? meetings : meetings.slice(0, MEETINGS_SHOWN)).map((entry) => (
            <ConversationLink
              key={entry.id}
              entry={entry}
              active={entry.id === activeId}
              icon={<Video aria-hidden className="size-4 shrink-0 text-muted" />}
              meta={meetingDate.format(new Date(entry.meeting?.startedAt ?? entry.createdAt))}
            />
          ))}
          {meetings.length > MEETINGS_SHOWN ? (
            <li>
              <button type="button" className="min-h-9 px-3 text-13 font-semibold text-accent-text" onClick={() => setAllMeetings((value) => !value)}>
                {allMeetings ? "Show fewer" : `Show all ${meetings.length}`}
              </button>
            </li>
          ) : null}
          {conversations.isSuccess && meetings.length === 0 ? <Empty>Chat from your meetings stays here after the call.</Empty> : null}
        </Section>
      </div>
      <NotificationPrompt />
      <NewMessageDialog open={dialog === "dm"} onOpenChange={(open) => setDialog(open ? "dm" : null)} />
      <NewChannelDialog open={dialog === "channel"} onOpenChange={(open) => setDialog(open ? "channel" : null)} />
      <BrowseChannelsDialog open={dialog === "browse"} onOpenChange={(open) => setDialog(open ? "browse" : null)} />
    </nav>
  );
}

function SearchBox() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (query.trim()) {
      void navigate({ to: "/chat/search", search: { q: query.trim() } });
    }
  }
  return (
    <form role="search" onSubmit={submit} className="px-3 pb-2">
      <label className="flex min-h-11 items-center gap-2 rounded-control border border-line bg-raised px-3 focus-within:border-accent">
        <Search aria-hidden className="size-4 text-muted" />
        <span className="sr-only">Search messages</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search messages"
          className="min-w-0 flex-1 bg-transparent text-14 text-text placeholder:text-muted focus-visible:outline-none"
        />
      </label>
    </form>
  );
}

function Section({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-4" aria-label={title}>
      <div className="flex items-center justify-between px-3 pb-1">
        <h2 className="text-12 font-semibold uppercase tracking-wide text-muted">{title}</h2>
        <div className="flex items-center">{actions}</div>
      </div>
      <ul className="flex flex-col">{children}</ul>
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <li className="px-3 py-1 text-13 text-muted">{children}</li>;
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-9 place-items-center rounded-[10px] text-muted hover:bg-raised hover:text-text">
      {children}
    </button>
  );
}

function NavLink({ to, icon, label }: { to: "/chat/contacts"; icon: ReactNode; label: string }) {
  return (
    <Link
      to={to}
      className="flex min-h-11 items-center gap-2.5 rounded-control px-3 text-14 text-text hover:bg-raised data-[status=active]:bg-raised data-[status=active]:font-semibold"
    >
      {icon}
      {label}
    </Link>
  );
}

function ConversationLink({ entry, active, icon, meta }: { entry: ConversationSummary; active: boolean; icon: ReactNode; meta?: string }) {
  const count = entry.kind === "dm" ? entry.unread : entry.mentions;
  const bold = entry.unread > 0 || entry.mentions > 0;
  const label = `${entry.kind === "channel" ? `#${entry.title}` : entry.title}${count > 0 ? `, ${count} unread` : bold ? ", unread messages" : ""}`;
  return (
    <li>
      <Link
        to="/chat/$conversationId"
        params={{ conversationId: entry.id }}
        aria-label={label}
        aria-current={active ? "page" : undefined}
        data-testid="conversation-link"
        data-unread={bold || undefined}
        className={cn(
          "flex min-h-11 items-center gap-2.5 rounded-control px-3 text-14 transition-colors transition-lumio hover:bg-raised",
          active ? "bg-raised font-semibold text-text" : bold ? "font-semibold text-text" : "text-muted",
        )}
      >
        {icon}
        <span className="min-w-0 flex-1 truncate">{entry.title}</span>
        {meta ? <span className="shrink-0 text-12 font-normal text-muted">{meta}</span> : null}
        {count > 0 ? (
          <span aria-hidden className="grid min-w-5 shrink-0 place-items-center rounded-full bg-accent px-1.5 text-12 font-semibold leading-5 text-on-accent">
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

/** Offers system notifications once (browsers only allow asking from a click). */
function NotificationPrompt() {
  const [permission, setPermission] = useState(() => platform().notificationPermission());
  if (permission !== "default") {
    return null;
  }
  return (
    <div className="m-3 flex flex-col gap-2 rounded-card border border-line bg-raised p-3">
      <p className="flex items-center gap-2 text-13">
        <BellRing aria-hidden className="size-4 shrink-0 text-accent-text" />
        Get notified about calls and messages while Lumio is in the background.
      </p>
      <Button size="sm" onClick={() => void platform().requestNotificationPermission().then(setPermission)}>
        Turn on notifications
      </Button>
    </div>
  );
}
