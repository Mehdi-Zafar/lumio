import type { Recording } from "@lumio/shared";
import { Button, cn, Spinner } from "@lumio/ui";
import { Download, Trash2 } from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";
import { formatDateTime, formatLength } from "@/lib/format";
import { useAppConfig } from "@/lib/use-app-config";

type Props = {
  recordings: Recording[];
  selected: Recording | undefined;
  onSelect: (id: string) => void;
  videoRef: RefObject<HTMLVideoElement | null>;
  onTime: (seconds: number) => void;
  /** Applied once the video can seek, after choosing a line in another recording. */
  pendingSeek: RefObject<number | null>;
  onDelete: ((recording: Recording) => void) | null;
};

export function RecordingPlayer({ recordings, selected, onSelect, videoRef, onTime, pendingSeek, onDelete }: Props) {
  const keptDays = useAppConfig().data?.recordingRetentionDays ?? 0;
  return (
    <section aria-labelledby="recording-heading" className="flex flex-col gap-3">
      <h2 id="recording-heading" className="text-18">
        Recording
      </h2>
      {recordings.length === 0 ? <p className="text-14 text-muted">This meeting was not recorded.</p> : null}
      {recordings.length > 1 ? (
        <div role="group" aria-label="Choose a recording" className="flex flex-wrap gap-2">
          {recordings.map((recording, index) => (
            <button
              key={recording.id}
              type="button"
              aria-pressed={recording.id === selected?.id}
              onClick={() => onSelect(recording.id)}
              className={cn(
                "min-h-11 rounded-control px-4 text-13 font-medium",
                recording.id === selected?.id ? "bg-accent text-on-accent" : "bg-raised hover:bg-raised-hover",
              )}
            >
              Part {index + 1}
            </button>
          ))}
        </div>
      ) : null}
      {selected ? (
        <>
          {selected.status === "ready" ? (
            <Video key={selected.id} recording={selected} videoRef={videoRef} onTime={onTime} pendingSeek={pendingSeek} />
          ) : (
            <div role="status" className="grid aspect-video place-items-center rounded-tile bg-surface p-5 text-center text-14 text-muted">
              {selected.status === "failed" ? (
                "This recording failed and no video was saved."
              ) : (
                <span className="flex flex-col items-center gap-3">
                  <Spinner className="size-6" />
                  {selected.status === "processing" ? "Preparing the video. This page updates by itself." : "Still recording…"}
                </span>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-13 text-muted">
            <span>
              {formatDateTime(new Date(selected.startedAt ?? selected.createdAt))}
              {selected.durationMs !== null ? ` · ${formatLength(selected.durationMs)}` : ""}
              {selected.sizeBytes !== null ? ` · ${(selected.sizeBytes / 1_000_000).toFixed(1)} MB` : ""}
            </span>
            <span className="flex flex-wrap items-center gap-2">
              {selected.status === "ready" ? (
                <a
                  href={`/api/recordings/${selected.id}/media?download=1`}
                  download
                  className="inline-flex min-h-9 items-center gap-2 rounded-control px-3 font-medium text-text hover:bg-raised"
                >
                  <Download aria-hidden className="size-4" />
                  Download
                </a>
              ) : null}
              {onDelete && (selected.status === "ready" || selected.status === "failed") ? (
                <Button size="sm" variant="ghost" icon={<Trash2 aria-hidden className="size-4" />} onClick={() => onDelete(selected)}>
                  Delete recording
                </Button>
              ) : null}
            </span>
          </div>
          {keptDays > 0 ? (
            <p className="text-13 text-muted">
              Recordings are deleted {keptDays} {keptDays === 1 ? "day" : "days"} after the meeting.
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function Video({
  recording,
  videoRef,
  onTime,
  pendingSeek,
}: {
  recording: Recording;
  videoRef: RefObject<HTMLVideoElement | null>;
  onTime: (seconds: number) => void;
  pendingSeek: RefObject<number | null>;
}) {
  const source = `/api/recordings/${recording.id}/media`;
  const retried = useRef(false);
  useEffect(() => {
    retried.current = false;
    onTime(0);
  }, [recording.id, onTime]);

  return (
    <video
      ref={videoRef}
      src={source}
      controls
      playsInline
      preload="metadata"
      aria-label="Meeting recording"
      className="aspect-video w-full rounded-tile bg-surface"
      onTimeUpdate={(event) => onTime(event.currentTarget.currentTime)}
      onLoadedMetadata={(event) => {
        const seek = pendingSeek.current;
        if (seek !== null) {
          pendingSeek.current = null;
          event.currentTarget.currentTime = seek;
          void event.currentTarget.play().catch(() => {});
        }
      }}
      onError={(event) => {
        // The storage link expires after a few hours; ask for a new one and carry on from the same place.
        const video = event.currentTarget;
        if (!retried.current) {
          retried.current = true;
          pendingSeek.current = video.currentTime || null;
          video.load();
        }
      }}
    />
  );
}
