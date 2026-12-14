import { useLocalParticipant } from "@livekit/components-react";
import { topics, type WaitingParticipant } from "@lumio/shared";
import { Button, cn } from "@lumio/ui";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { AgendaPanel } from "@/features/activities/AgendaPanel";
import { PollsAndQuestions } from "@/features/activities/PollsAndQuestions";
import { NotesPanel } from "@/features/notes/NotesPanel";
import { ConversationView } from "@/features/chat/ConversationView";
import { plainText } from "@/features/chat/plain-text";
import { realtime, useRealtime } from "@/lib/realtime";
import { toast } from "@/lib/toast";
import { useCallInfo } from "./call-context";
import { useCallUi, type PanelTab } from "./call-store";
import { PeoplePanel } from "./PeoplePanel";

const tabs: Array<{ value: PanelTab; label: string }> = [
  { value: "chat", label: "Chat" },
  { value: "notes", label: "Notes" },
  { value: "agenda", label: "Agenda" },
  { value: "activities", label: "Polls & Q&A" },
  { value: "people", label: "People" },
];

function PanelContent({ tab, waiting, isHost }: { tab: PanelTab; waiting: WaitingParticipant[]; isHost: boolean }) {
  switch (tab) {
    case "chat":
      return <MeetingChat />;
    case "notes":
      return <NotesPanel />;
    case "agenda":
      return <AgendaPanel isHost={isHost} />;
    case "activities":
      return <PollsAndQuestions isHost={isHost} />;
    case "people":
      return <PeoplePanel waiting={waiting} />;
  }
}

/** The 340px panel (a sheet on phones) with pill tabs, as in the design. */
export function SidePanel({ tab, waiting, isHost }: { tab: PanelTab; waiting: WaitingParticipant[]; isHost: boolean }) {
  const setPanel = useCallUi((state) => state.setPanel);
  const label = tabs.find((option) => option.value === tab)?.label ?? "Panel";
  return (
    <aside aria-label={label} className="lumio-fade flex h-full min-h-0 w-full flex-col overflow-hidden rounded-panel border border-line bg-surface">
      <header className="flex items-center gap-2 px-3 pb-2 pt-3">
        <div role="tablist" aria-label="Panel" className="flex flex-1 flex-wrap gap-1.5">
          {tabs.map((option) => (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={tab === option.value}
              onClick={() => setPanel(option.value)}
              className={cn(
                "inline-flex min-h-11 items-center rounded-control px-3 text-14 font-medium transition-colors transition-lumio",
                tab === option.value ? "bg-accent text-on-accent" : "bg-raised text-text hover:bg-raised-hover",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="sm" aria-label={`Close ${label.toLowerCase()} panel`} icon={<X aria-hidden className="size-4" />} onClick={() => setPanel(null)} />
      </header>
      <div role="tabpanel" aria-label={label} className="flex min-h-0 flex-1 flex-col">
        <PanelContent tab={tab} waiting={waiting} isHost={isHost} />
      </div>
    </aside>
  );
}

function MeetingChat() {
  const { conversationId } = useCallInfo();
  const { localParticipant } = useLocalParticipant();
  const [thread, setThread] = useState<string | null>(null);
  const [anchorKey, setAnchorKey] = useState(0);
  return (
    <ConversationView
      key={anchorKey}
      conversationId={conversationId}
      me={localParticipant.identity}
      myName={localParticipant.name || "You"}
      summary={undefined}
      anchor={null}
      thread={thread}
      onThreadChange={setThread}
      onJumpToLatest={() => setAnchorKey((value) => value + 1)}
      variant="panel"
    />
  );
}

/**
 * Follows the meeting chat for the whole call (guests included): while the chat tab is closed, new messages
 * show as a toast with "Open chat" and count on the More menu.
 */
export function useMeetingChatNotices(): void {
  const { conversationId } = useCallInfo();
  const { localParticipant } = useLocalParticipant();
  const me = localParticipant.identity;

  useEffect(() => realtime.subscribe(topics.conversation(conversationId)), [conversationId]);

  useRealtime(null, (event) => {
    if (event.type !== "message.created" || event.message.conversationId !== conversationId || event.message.author.id === me) {
      return;
    }
    const ui = useCallUi.getState();
    if (ui.panel === "chat") {
      return;
    }
    ui.bumpChatUnread();
    const preview = event.message.kind === "text" ? plainText(event.message, 80) || "Sent a file" : "Started a call";
    toast(`${event.message.author.name}: ${preview}`, "info", { label: "Open chat", run: () => useCallUi.getState().setPanel("chat") });
  });
}
