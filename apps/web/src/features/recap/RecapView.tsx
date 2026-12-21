import type { Recap, Recording } from "@lumio/shared";
import { Button, Chip, cn, Dialog, TextField } from "@lumio/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { Markdown } from "@/features/chat/Markdown";
import { Attachments } from "@/features/chat/MessageItem";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, formatLength } from "@/lib/format";
import { toast } from "@/lib/toast";
import { useAppConfig } from "@/lib/use-app-config";
import { RecapAgenda, RecapPolls, RecapQuestions } from "./RecapActivities";
import { RecapDocument } from "./RecapDocument";
import { meetingTimes, RecapDecisions, RecapMoments, RecapSummary } from "./RecapOutcomes";
import { RecordingPlayer } from "./RecordingPlayer";
import { TranscriptPanel } from "./TranscriptPanel";
import { buildLines, currentLineId, matches, type PlayPoint } from "./transcript-logic";

type Doomed = { kind: "recording"; recording: Recording } | { kind: "transcript" };

/** One run of a meeting: recording, transcript, chat and who was there, searchable in one place. */
export function RecapView({ recap, me }: { recap: Recap; me: string }) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [doomed, setDoomed] = useState<Doomed | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pendingSeek = useRef<number | null>(null);

  const recordings = recap.recordings;
  const selected = recordings.find((r) => r.id === chosen) ?? recordings.find((r) => r.status === "ready") ?? recordings[0];
  const lines = useMemo(() => buildLines(recap.transcript, recap.recordings, recap.session.startedAt), [recap]);
  // A saved transcript stays readable after transcription is switched off.
  const showTranscript = useAppConfig().data?.transcription === true || recap.transcript.length > 0;
  const currentId = selected ? currentLineId(lines, selected.id, time) : null;
  const chat = recap.chat.filter(
    (message) => !message.deletedAt && matches(query, message.body, message.author.name, ...message.attachments.map((a) => a.name)),
  );
  const onTime = useCallback((seconds: number) => setTime(seconds), []);

  function play(point: PlayPoint) {
    const video = videoRef.current;
    video?.scrollIntoView({ block: "nearest" });
    if (selected?.id === point.recordingId && video && video.readyState > 0) {
      video.currentTime = point.seconds;
      setTime(point.seconds);
      void video.play().catch(() => {});
      return;
    }
    pendingSeek.current = point.seconds;
    setChosen(point.recordingId);
  }
  const times = meetingTimes(recap);

  const { startedAt, endedAt } = recap.session;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-22 sm:text-40">{recap.meeting.title}</h1>
        <p className="text-14 text-muted">
          {formatDateTime(new Date(startedAt))}
          {endedAt ? ` · ${formatLength(new Date(endedAt).getTime() - new Date(startedAt).getTime())}` : " · In progress"}
        </p>
        {recap.attendees.length > 0 ? (
          <ul aria-label="Who was there" className="flex flex-wrap gap-2">
            {recap.attendees.map((person, index) => (
              <li key={index}>
                <Chip>
                  {person.name}
                  {person.isGuest ? <span className="text-muted"> · Guest</span> : null}
                </Chip>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="max-w-md">
        <TextField
          label="Search this meeting"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Words or a name"
        />
      </div>

      <RecapSummary recap={recap} query={query} times={times} onPlay={play} />
      <RecapDecisions outcomes={recap.outcomes} query={query} times={times} onPlay={play} />
      <RecapMoments moments={recap.moments} lines={lines} query={query} times={times} onPlay={play} />

      {/* Recording, transcript, chat on a phone; on a wide screen the transcript sits beside the other two. */}
      <div className={cn("grid items-start gap-6", showTranscript && "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[auto_1fr]")}>
        <div className="min-w-0 lg:col-start-1">
          <RecordingPlayer
            recordings={recordings}
            selected={selected}
            onSelect={setChosen}
            videoRef={videoRef}
            onTime={onTime}
            pendingSeek={pendingSeek}
            onDelete={recap.isHost ? (recording) => setDoomed({ kind: "recording", recording }) : null}
          />
        </div>

        {showTranscript ? (
          <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <TranscriptPanel
              lines={lines}
              query={query}
              currentId={currentId}
              onPlay={(line) => line.play && play(line.play)}
              onDelete={recap.isHost ? () => setDoomed({ kind: "transcript" }) : null}
            />
          </div>
        ) : null}

        <section aria-labelledby="chat-heading" className="flex min-w-0 flex-col gap-3 lg:col-start-1">
          <h2 id="chat-heading" className="text-18">
            Chat
          </h2>
          {chat.length === 0 ? (
            <p className="text-14 text-muted">{query ? "No messages match your search." : "No messages from this meeting."}</p>
          ) : (
            <ul className="flex max-h-[50dvh] flex-col gap-3 overflow-y-auto rounded-panel border border-line bg-surface p-4">
              {chat.map((message) => (
                <li key={message.id} data-testid="recap-message">
                  <p className="text-12 text-muted">
                    <span className="font-semibold text-text">{message.author.name}</span> · {formatDateTime(new Date(message.createdAt))}
                  </p>
                  <Markdown message={message} me={me} />
                  {message.attachments.length > 0 ? <Attachments attachments={message.attachments} /> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <RecapAgenda items={recap.agenda} query={query} />
      {recap.hasDocument ? (
        <RecapDocument sessionId={recap.session.id} live={endedAt === null} agenda={recap.agenda} query={query} />
      ) : null}
      <RecapPolls polls={recap.polls} query={query} />
      <RecapQuestions questions={recap.questions} query={query} />

      {recap.otherSessions.length > 0 ? (
        <section aria-labelledby="other-heading" className="flex flex-col gap-2">
          <h2 id="other-heading" className="text-18">
            Other times this met
          </h2>
          <ul className="flex flex-wrap gap-2">
            {recap.otherSessions.map((session) => (
              <li key={session.id}>
                <Link
                  to="/recap/$sessionId"
                  params={{ sessionId: session.id }}
                  className="inline-flex min-h-11 items-center rounded-control bg-raised px-4 text-13 font-medium hover:bg-raised-hover"
                >
                  {formatDateTime(new Date(session.startedAt))}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <DeleteDialog sessionId={recap.session.id} doomed={doomed} onClose={() => setDoomed(null)} />
    </div>
  );
}

function DeleteDialog({ sessionId, doomed, onClose }: { sessionId: string; doomed: Doomed | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: (target: Doomed) =>
      api(target.kind === "recording" ? `/recordings/${target.recording.id}` : `/sessions/${sessionId}/transcript`, { method: "DELETE" }),
    onSuccess: async () => {
      onClose();
      await queryClient.invalidateQueries({ queryKey: ["recap", sessionId] });
    },
    onError: (error) => toast(error instanceof ApiError ? error.message : "Could not delete it.", "warning"),
  });
  const what = doomed?.kind === "transcript" ? "transcript" : "recording";

  return (
    <Dialog
      open={doomed !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      title={`Delete this ${what}?`}
      description={
        what === "transcript"
          ? "The transcript and the summary made from it are removed for everyone and cannot be recovered. Confirmed decisions and tasks stay."
          : "It is removed for everyone and cannot be recovered."
      }
    >
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Keep it
        </Button>
        <Button variant="danger" loading={remove.isPending} onClick={() => doomed && remove.mutate(doomed)}>
          Delete {what}
        </Button>
      </div>
    </Dialog>
  );
}
