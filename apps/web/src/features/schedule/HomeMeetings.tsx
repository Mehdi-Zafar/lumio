import { describeRecurrence, type MeetingHistoryEntry, type ScheduledMeeting } from "@lumio/shared";
import { Button, cn, Dialog } from "@lumio/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CalendarPlus, Check, Link2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { announce } from "@/lib/announce";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, formatWhen } from "@/lib/format";
import { toast } from "@/lib/toast";
import { platform } from "@/platform";
import { ScheduleDialog } from "./ScheduleDialog";

const action = "inline-flex min-h-11 items-center gap-1.5 rounded-control px-3 text-13 font-semibold hover:bg-raised";

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="w-full max-w-xl">
      <h2 id={id} className="mb-2 text-12 font-semibold uppercase tracking-wide text-muted">
        {title}
      </h2>
      {children}
    </section>
  );
}

const list = "flex flex-col divide-y divide-line rounded-card border border-line bg-surface";

function CopyLink({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={copied ? "Copied" : `Copy invite link for ${label}`}
      className={action}
      onClick={() => {
        void platform()
          .copyText(platform().meetingLink(code))
          .then(() => {
            setCopied(true);
            announce("Invite link copied");
            window.setTimeout(() => setCopied(false), 2000);
          });
      }}
    >
      {copied ? <Check aria-hidden className="size-4" /> : <Link2 aria-hidden className="size-4" />}
      {copied ? "Copied" : "Copy link"}
    </button>
  );
}

function StartLink({ code, label, children }: { code: string; label: string; children: ReactNode }) {
  return (
    <Link to="/m/$code" params={{ code }} aria-label={label} className={cn(action, "bg-raised hover:bg-raised-hover")}>
      {children}
    </Link>
  );
}

export function ScheduleButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="lg" icon={<CalendarPlus aria-hidden className="size-5" />} onClick={() => setOpen(true)}>
        Schedule
      </Button>
      <ScheduleDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

export function UpcomingMeetings() {
  const upcoming = useQuery({
    queryKey: ["me", "upcoming"],
    queryFn: async () => (await api<{ meetings: ScheduledMeeting[] }>("/me/upcoming")).meetings,
  });
  const meetings = upcoming.data?.slice(0, 5) ?? [];
  if (upcoming.isError) {
    return (
      <p role="alert" className="text-14 text-muted">
        Your upcoming meetings could not be loaded.
      </p>
    );
  }
  if (meetings.length === 0) {
    return null;
  }
  return (
    <Section id="upcoming-heading" title="Upcoming">
      <ul className={list}>
        {meetings.map((meeting) => (
          <UpcomingRow key={meeting.code} meeting={meeting} />
        ))}
      </ul>
    </Section>
  );
}

function UpcomingRow({ meeting }: { meeting: ScheduledMeeting }) {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<"edit" | "cancel" | null>(null);
  const repeats = describeRecurrence(meeting.schedule);
  const cancel = useMutation({
    mutationFn: () => api(`/meetings/${meeting.code}`, { method: "DELETE" }),
    onSuccess: async () => {
      setDialog(null);
      toast("Meeting cancelled", "success");
      await queryClient.invalidateQueries({ queryKey: ["me", "upcoming"] });
    },
    onError: (error) => toast(error instanceof ApiError ? error.message : "Could not cancel the meeting.", "warning"),
  });

  return (
    <li className="flex flex-col gap-1 px-4 py-3" data-testid="upcoming-meeting">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-14 font-medium">{meeting.title}</span>
          <span className="block text-12 text-muted">
            {formatWhen(new Date(meeting.nextStartsAt))} · {meeting.schedule.durationMinutes} min
            {repeats ? ` · ${repeats}` : ""}
          </span>
        </span>
        <StartLink code={meeting.code} label={`${meeting.isHost ? "Start" : "Join"} ${meeting.title}`}>
          {meeting.isHost ? "Start" : "Join"}
        </StartLink>
      </div>
      <div className="-ml-3 flex flex-wrap items-center">
        <CopyLink code={meeting.code} label={meeting.title} />
        <a href={`/api/meetings/${meeting.code}/calendar.ics`} download className={action} aria-label={`Add ${meeting.title} to your calendar`}>
          Add to calendar
        </a>
        {meeting.isHost ? (
          <>
            <button type="button" className={action} aria-label={`Change ${meeting.title}`} onClick={() => setDialog("edit")}>
              Change
            </button>
            <button type="button" className={cn(action, "text-danger")} aria-label={`Cancel ${meeting.title}`} onClick={() => setDialog("cancel")}>
              Cancel
            </button>
          </>
        ) : null}
      </div>
      <ScheduleDialog open={dialog === "edit"} onOpenChange={(open) => setDialog(open ? "edit" : null)} meeting={meeting} />
      <Dialog
        open={dialog === "cancel"}
        onOpenChange={(open) => setDialog(open ? "cancel" : null)}
        title={`Cancel ${meeting.title}?`}
        description={repeats ? "Every future occurrence is cancelled. The link stops working." : "The link stops working."}
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDialog(null)}>
            Keep it
          </Button>
          <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>
            Cancel meeting
          </Button>
        </div>
      </Dialog>
    </li>
  );
}

export function PersonalRoom() {
  const room = useQuery({ queryKey: ["me", "room"], queryFn: () => api<{ code: string }>("/me/room"), staleTime: Infinity });
  if (!room.data) {
    return null;
  }
  const { code } = room.data;
  return (
    <Section id="room-heading" title="Your personal room">
      <div className="flex flex-wrap items-center gap-2 rounded-card border border-line bg-surface px-4 py-2">
        <span className="min-w-0 flex-1 truncate font-mono text-14" data-testid="room-code">
          {code}
        </span>
        <CopyLink code={code} label="your personal room" />
        <StartLink code={code} label="Open your personal room">
          Open
        </StartLink>
      </div>
    </Section>
  );
}

/** Meeting history: the last few meetings, with their meeting page and chat. */
export function RecentMeetings() {
  const history = useQuery({
    queryKey: ["me", "meetings"],
    queryFn: async () => (await api<{ meetings: MeetingHistoryEntry[] }>("/me/meetings")).meetings,
  });
  const meetings = history.data?.slice(0, 5) ?? [];
  if (meetings.length === 0) {
    return null;
  }
  return (
    <Section id="recent-heading" title="Recent meetings">
      <ul className={list}>
        {meetings.map((entry) => (
          <li key={entry.meetingId} className="flex min-h-14 flex-wrap items-center gap-x-3 px-4 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-14 font-medium">{entry.title}</span>
              <span className="block text-12 text-muted">
                {formatDateTime(new Date(entry.joinedAt))}
                {entry.hasRecording ? " · Recorded" : ""}
                {entry.hasTranscript ? " · Transcript" : ""}
              </span>
            </span>
            {entry.sessionId ? (
              <Link to="/recap/$sessionId" params={{ sessionId: entry.sessionId }} className={cn(action, "text-accent-text")} aria-label={`Meeting page for ${entry.title}`}>
                Meeting page
              </Link>
            ) : null}
            {entry.conversationId ? (
              <Link to="/chat/$conversationId" params={{ conversationId: entry.conversationId }} className={cn(action, "text-accent-text")}>
                Chat
              </Link>
            ) : null}
            <StartLink code={entry.code} label={`Rejoin ${entry.title}`}>
              Rejoin
            </StartLink>
          </li>
        ))}
      </ul>
    </Section>
  );
}
