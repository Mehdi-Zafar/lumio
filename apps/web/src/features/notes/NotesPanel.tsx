import { useLocalParticipant } from "@livekit/components-react";
import { agendaNotesField, NOTES_FIELD } from "@lumio/shared";
import { cn } from "@lumio/ui";
import { useMemo } from "react";
import { Loading } from "@/features/activities/AgendaPanel";
import { useActivities } from "@/features/activities/use-activities";
import { useSharedDocument } from "@/features/collab/use-shared-document";
import { caretTones, NoteEditor, type Author } from "./NoteEditor";

function toneFor(identity: string): Author["tone"] {
  const sum = [...identity].reduce((total, char) => total + char.charCodeAt(0), 0);
  return caretTones[sum % caretTones.length] ?? "accent";
}

/** Shared notes: one block for the meeting, plus one per agenda item. */
export function NotesPanel() {
  const shared = useSharedDocument();
  const activities = useActivities();
  const { localParticipant } = useLocalParticipant();
  const identity = localParticipant.identity;
  const name = localParticipant.name || "Guest";
  const author = useMemo(() => ({ name, tone: toneFor(identity) }), [name, identity]);

  if (!shared?.synced) {
    return <Loading failed={activities.isError} />;
  }
  const agenda = activities.data?.agenda ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
      {shared.connected ? null : (
        <p role="status" className="text-13 text-accent-text">
          Reconnecting… what you type is kept and sent when the connection is back.
        </p>
      )}
      <section className="flex flex-col gap-2">
        <h3 className="px-1 text-12 font-semibold uppercase tracking-wide text-muted">Meeting notes</h3>
        <NoteEditor shared={shared} field={NOTES_FIELD} label="Meeting notes" author={author} />
      </section>
      {agenda.map((item) => (
        <section key={item.id} className="flex flex-col gap-2">
          <h3 className={cn("px-1 text-12 font-semibold uppercase tracking-wide", item.runningSince ? "text-accent-text" : "text-muted")}>
            {item.title}
            {item.runningSince ? " · now" : ""}
          </h3>
          <NoteEditor shared={shared} field={agendaNotesField(item.id)} label={`Notes for ${item.title}`} author={author} />
        </section>
      ))}
    </div>
  );
}
