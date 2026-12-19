import { useLocalParticipant } from "@livekit/components-react";
import { topics, type WaitingParticipant } from "@lumio/shared";
import { Button, cn } from "@lumio/ui";
import { PictureInPicture2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { AgendaPanel } from "@/features/activities/AgendaPanel";
import { PollsAndQuestions } from "@/features/activities/PollsAndQuestions";
import { useActivities } from "@/features/activities/use-activities";
import { CatchUpPanel } from "@/features/assistant/CatchUpPanel";
import { ConversationView } from "@/features/chat/ConversationView";
import { plainText } from "@/features/chat/plain-text";
import { NotesPanel } from "@/features/notes/NotesPanel";
import { OutcomesPanel } from "@/features/outcomes/OutcomesPanel";
import { DockedPanel, WIDE_SCREEN } from "@/features/panels/DockedPanel";
import { FloatingPanel } from "@/features/panels/FloatingPanel";
import { realtime, useRealtime } from "@/lib/realtime";
import { toast } from "@/lib/toast";
import { useMediaQuery } from "@/lib/use-media-query";
import { useCallInfo } from "./call-context";
import { useCallUi, type PanelTab } from "./call-store";
import { PeoplePanel } from "./PeoplePanel";

export const PANEL_LABELS: Record<PanelTab, string> = {
  outcomes: "Outcomes",
  chat: "Chat",
  notes: "Notes",
  agenda: "Agenda",
  activities: "Polls & Q&A",
  people: "People",
  catchup: "Catch me up",
};

/** Catch me up is opened from the dock or the menu, so it has a tab only while it is open. */
const TABS: PanelTab[] = ["outcomes", "chat", "notes", "agenda", "activities", "people"];

type ContentProps = { waiting: WaitingParticipant[]; isHost: boolean };

function PanelContent({ tab, waiting, isHost }: ContentProps & { tab: PanelTab }) {
  switch (tab) {
    case "outcomes":
      return <OutcomesPanel />;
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
    case "catchup":
      return <CatchUpPanel />;
  }
}

/** The panel beside the stage (a sheet on phones) with pill tabs, and the one popped out into a window. */
export function Panels({ waiting, isHost }: ContentProps) {
  const panel = useCallUi((state) => state.panel);
  const floating = useCallUi((state) => state.floating);
  const dock = useCallUi((state) => state.dock);
  const closeFloating = useCallUi((state) => state.closeFloating);
  const wide = useMediaQuery(WIDE_SCREEN);

  // There is no room for windows on a small screen: the floating panel goes back into the sheet.
  useEffect(() => {
    if (!wide && floating) {
      dock();
    }
  }, [wide, floating, dock]);

  return (
    <>
      {panel ? (
        <DockedPanel>
          <SidePanel tab={panel} waiting={waiting} isHost={isHost} canFloat={wide} />
        </DockedPanel>
      ) : null}
      {floating && wide ? (
        <FloatingPanel title={PANEL_LABELS[floating]} onDock={dock} onClose={closeFloating}>
          <PanelContent tab={floating} waiting={waiting} isHost={isHost} />
        </FloatingPanel>
      ) : null}
    </>
  );
}

function SidePanel({ tab, waiting, isHost, canFloat }: ContentProps & { tab: PanelTab; canFloat: boolean }) {
  const setPanel = useCallUi((state) => state.setPanel);
  const float = useCallUi((state) => state.float);
  const floating = useCallUi((state) => state.floating);
  const suggestions = useActivities().data?.suggestions.length ?? 0;
  const label = PANEL_LABELS[tab];
  const shown = [...TABS, ...(tab === "catchup" ? (["catchup"] as const) : [])].filter((value) => value !== floating);
  return (
    <aside aria-label={label} className="lumio-fade flex h-full min-h-0 w-full flex-col overflow-hidden rounded-panel border border-line bg-surface">
      <header className="flex items-start gap-2 px-3 pb-2 pt-3">
        <div role="tablist" aria-label="Panel" className="flex flex-1 flex-wrap gap-1.5">
          {shown.map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setPanel(value)}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-control px-3 text-13 font-medium transition-colors transition-lumio",
                tab === value ? "bg-accent text-on-accent" : "bg-raised text-text hover:bg-raised-hover",
              )}
            >
              {PANEL_LABELS[value]}
              {value === "outcomes" && suggestions > 0 && tab !== value ? (
                <span className="rounded-full bg-accent px-1.5 text-12 font-semibold text-on-accent">
                  {suggestions}
                  <span className="sr-only"> suggestions</span>
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <div className="flex shrink-0 flex-col gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="min-h-11"
            aria-label={`Close ${label.toLowerCase()} panel`}
            icon={<X aria-hidden className="size-4" />}
            onClick={() => setPanel(null)}
          />
          {canFloat ? (
            <Button
              variant="ghost"
              size="sm"
              className="min-h-11"
              aria-label={`Pop out ${label.toLowerCase()} panel`}
              icon={<PictureInPicture2 aria-hidden className="size-4" />}
              onClick={() => float(tab)}
            />
          ) : null}
        </div>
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
    if (ui.panel === "chat" || ui.floating === "chat") {
      return;
    }
    ui.bumpChatUnread();
    const preview = event.message.kind === "text" ? plainText(event.message, 80) || "Sent a file" : "Started a call";
    toast(`${event.message.author.name}: ${preview}`, "info", { label: "Open chat", run: () => useCallUi.getState().setPanel("chat") });
  });
}
