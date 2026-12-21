import { describePresence, type ConversationDetail, type ConversationSummary } from "@lumio/shared";
import { Button, cn } from "@lumio/ui";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, MoreVertical, Phone, Settings2, Users, Video } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { useStartCall } from "@/features/calls/start-call";
import { ChannelSettingsDialog } from "@/features/channels/ChannelSettingsDialog";
import { chatKeys } from "@/features/chat/chat-api";
import { ConversationView, useConversationDetail } from "@/features/chat/ConversationView";
import { AddPeopleDialog, ChannelIcon } from "@/features/chat/dialogs";
import { useConversations } from "@/features/chat/Sidebar";
import { PresenceDot } from "@/features/presence/PresenceDot";
import { usePresence } from "@/features/presence/presence-store";
import { api, ApiError } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { toast } from "@/lib/toast";
import { useMediaQuery } from "@/lib/use-media-query";

type Search = { thread?: string; m?: string };

export const Route = createFileRoute("/chat/$conversationId")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search.thread === "string" && search.thread ? { thread: search.thread } : {}),
    ...(typeof search.m === "string" && search.m ? { m: search.m } : {}),
  }),
  component: ConversationPage,
});

function ConversationPage() {
  const { conversationId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const session = authClient.useSession();
  const conversations = useConversations();
  const wide = useMediaQuery("(min-width: 1180px)");
  const summary = conversations.data?.find((entry) => entry.id === conversationId);
  const user = session.data?.user;

  return (
    <ConversationView
      key={conversationId}
      conversationId={conversationId}
      me={user?.id ?? null}
      myName={user?.name ?? "You"}
      summary={summary}
      anchor={search.m ?? null}
      thread={search.thread ?? null}
      onThreadChange={(thread) => void navigate({ search: (previous) => ({ ...(thread ? { thread } : {}), ...(previous.m ? { m: previous.m } : {}) }) })}
      onJumpToLatest={() => void navigate({ search: (previous) => (previous.thread ? { thread: previous.thread } : {}) })}
      variant="page"
      wideThread={wide}
      header={<Header conversationId={conversationId} summary={summary} />}
    />
  );
}

const meetingDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function Header({ conversationId, summary }: { conversationId: string; summary: ConversationSummary | undefined }) {
  const detail = useConversationDetail(conversationId);
  const info = detail.data;
  const current = summary ?? info?.conversation;
  const peerPresence = usePresence(current?.peer?.id);
  const startCall = useStartCall();
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState(false);
  const me = authClient.useSession().data?.user.id;
  if (!current || !info) {
    return null;
  }

  let subtitle = "";
  if (current.kind === "dm") {
    subtitle = describePresence(peerPresence) + (peerPresence?.statusText ? ` · ${peerPresence.statusText}` : "");
  } else if (current.kind === "channel") {
    subtitle = [current.archived ? "Archived" : null, current.topic, `${current.memberCount} ${current.memberCount === 1 ? "member" : "members"}`]
      .filter(Boolean)
      .join(" · ");
  } else if (current.meeting) {
    subtitle = `Meeting chat · ${meetingDate.format(new Date(current.meeting.startedAt ?? current.createdAt))}`;
  }

  return (
    <header data-testid="conversation-header" className="flex min-h-16 items-center gap-3 border-b border-line px-3 sm:px-4">
      <Link to="/chat" aria-label="Back to conversations" className="grid size-11 place-items-center rounded-control text-muted hover:bg-raised md:hidden">
        <ArrowLeft aria-hidden className="size-5" />
      </Link>
      <span className="grid size-6 shrink-0 place-items-center">
        {current.kind === "channel" ? (
          <ChannelIcon isPrivate={current.isPrivate} className="size-5 text-muted" />
        ) : current.kind === "dm" && current.peer ? (
          <PresenceDot userId={current.peer.id} className="size-3" />
        ) : (
          <Video aria-hidden className="size-5 text-muted" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-display text-18 font-semibold">{current.title}</h1>
        {subtitle ? <p className="truncate text-13 text-muted">{subtitle}</p> : null}
      </div>
      {current.kind === "meeting" && current.meeting ? (
        <Link
          to="/m/$code"
          params={{ code: current.meeting.code }}
          className="inline-flex min-h-11 items-center gap-2 rounded-control bg-raised px-4 text-14 font-medium hover:bg-raised-hover"
        >
          <Video aria-hidden className="size-4" />
          <span className="hidden sm:inline">Open meeting</span>
        </Link>
      ) : null}
      {current.kind !== "meeting" && !current.archived ? <CallButton detail={info} loading={startCall.isPending} onCall={() => startCall.mutate(conversationId)} /> : null}
      {current.kind === "channel" ? (
        <ChannelMenu
          conversationId={conversationId}
          onAdd={current.archived ? null : () => setAdding(true)}
          onSettings={current.canManage ? () => setSettings(true) : null}
        />
      ) : null}
      {current.kind === "channel" ? (
        <AddPeopleDialog open={adding} onOpenChange={setAdding} conversationId={conversationId} memberIds={info.members.map((member) => member.id)} />
      ) : null}
      {current.kind === "channel" && current.canManage && me ? (
        // The sidebar's live summary is newer than the detail query.
        <ChannelSettingsDialog open={settings} onOpenChange={setSettings} detail={{ ...info, conversation: current }} me={me} />
      ) : null}
    </header>
  );
}

function CallButton({ detail, loading, onCall }: { detail: ConversationDetail; loading: boolean; onCall: () => void }) {
  if (detail.activeCall) {
    return (
      <Link
        to="/m/$code"
        params={{ code: detail.activeCall.meetingCode }}
        search={{ autojoin: true }}
        className="inline-flex min-h-11 items-center gap-2 rounded-control bg-teal px-4 text-14 font-semibold text-bg"
      >
        <Phone aria-hidden className="size-4" />
        Join call
      </Link>
    );
  }
  const others = detail.members.length - 1;
  return (
    <Button
      variant="accent"
      loading={loading}
      disabled={others < 1}
      icon={<Phone aria-hidden className="size-4" />}
      aria-label={detail.conversation.kind === "channel" ? "Start a call with the channel" : `Call ${detail.conversation.title}`}
      onClick={onCall}
      className={cn("shrink-0")}
    >
      <span className="hidden sm:inline">Call</span>
    </Button>
  );
}

const itemClass =
  "flex min-h-11 cursor-default select-none items-center gap-3 rounded-[10px] px-3 text-14 outline-none data-[highlighted]:bg-raised";

function ChannelMenu({
  conversationId,
  onAdd,
  onSettings,
}: {
  conversationId: string;
  onAdd: (() => void) | null;
  onSettings: (() => void) | null;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  async function leave() {
    try {
      await api(`/channels/${conversationId}/leave`, { method: "POST" });
      await queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
      void navigate({ to: "/chat" });
    } catch (error) {
      toast(error instanceof ApiError ? error.message : "Could not leave the channel.", "warning");
    }
  }
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" aria-label="Channel options" icon={<MoreVertical aria-hidden className="size-5" />} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="lumio-fade z-50 min-w-52 rounded-card border border-line bg-surface p-1.5 text-text shadow-float">
          {onAdd ? (
            <DropdownMenu.Item className={itemClass} onSelect={onAdd}>
              <Users aria-hidden className="size-4" />
              Add people
            </DropdownMenu.Item>
          ) : null}
          {onSettings ? (
            <DropdownMenu.Item className={itemClass} onSelect={onSettings}>
              <Settings2 aria-hidden className="size-4" />
              Channel settings
            </DropdownMenu.Item>
          ) : null}
          <DropdownMenu.Item className={cn(itemClass, "text-danger")} onSelect={() => void leave()}>
            Leave channel
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
