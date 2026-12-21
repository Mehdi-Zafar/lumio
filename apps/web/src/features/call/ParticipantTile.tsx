import { isTrackReference, useIsMuted, useIsSpeaking, useParticipantInfo, VideoTrack, type TrackReferenceOrPlaceholder } from "@livekit/components-react";
import { LocalVideoTrack } from "livekit-client";
import { facesAway } from "@/features/media/camera-flip";
import { parseParticipantMetadata } from "@lumio/shared";
import { Avatar, Chip, cn, tileColorClass } from "@lumio/ui";
import { Track } from "livekit-client";
import { Hand, MicOff, MonitorUp, Pin, PinOff } from "lucide-react";
import type { CSSProperties } from "react";
import { AnnotationLayer } from "./AnnotationLayer";
import { useCallUi } from "./call-store";
import { useHandQueue } from "./use-participant-state";
import { useReactionsFor } from "./use-reactions";
import { trackKey } from "./use-stage";

type Props = {
  trackRef: TrackReferenceOrPlaceholder;
  className?: string;
  style?: CSSProperties;
  /** Size of the placeholder avatar. */
  avatarSize?: "md" | "lg" | "xl";
  /** Compact tiles (strip) hide secondary controls. */
  compact?: boolean;
};

export function ParticipantTile({ trackRef, className, style, avatarSize = "lg", compact = false }: Props) {
  const participant = trackRef.participant;
  const speaking = useIsSpeaking(participant);
  const micMuted = useIsMuted({ participant, source: Track.Source.Microphone });
  const hands = useHandQueue();
  const reactions = useReactionsFor(participant.identity);
  const key = trackKey(trackRef);
  const pinned = useCallUi((state) => state.pinned === key);
  const togglePin = useCallUi((state) => state.togglePin);

  const { metadata } = useParticipantInfo({ participant });
  const away = parseParticipantMetadata(metadata)?.away;
  const elsewhere = !away ? null : away.kind === "huddle" ? "in a huddle" : "in a breakout room";
  const isLocal = participant.isLocal;
  const isScreen = trackRef.source === Track.Source.ScreenShare;
  const name = participant.name || participant.identity;
  const label = isScreen ? `${isLocal ? "You are" : `${name} is`} presenting` : isLocal ? "You" : name;
  const hasVideo = isTrackReference(trackRef) && !trackRef.publication.isMuted;
  const handPosition = isScreen ? undefined : hands.order.get(participant.identity);

  const description = [
    label,
    !isScreen && speaking ? "speaking" : null,
    !isScreen && micMuted ? "muted" : null,
    !isScreen ? elsewhere : null,
    handPosition ? `hand raised, number ${handPosition} in the queue` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <figure
      data-testid={isScreen ? "screen-tile" : "participant-tile"}
      data-identity={participant.identity}
      data-speaking={(!isScreen && speaking) || undefined}
      aria-label={description}
      className={cn(
        "group relative m-0 grid min-h-0 min-w-0 shrink-0 place-items-center overflow-hidden rounded-tile transition-shadow transition-lumio",
        isScreen ? "bg-bg ring-1 ring-line" : tileColorClass(participant.identity),
        !isScreen && speaking && "speaker-glow",
        className,
      )}
      style={style}
    >
      {hasVideo ? (
        <VideoTrack
          trackRef={trackRef}
          className={cn("absolute inset-0 size-full", isScreen ? "object-contain" : "object-cover")}
          // Your own picture is mirrored, as in a mirror, unless it is the camera facing away from you.
          style={isLocal && !isScreen && !rearCamera(trackRef) ? { transform: "scaleX(-1)" } : undefined}
        />
      ) : isScreen ? (
        <MonitorUp aria-hidden className="size-10 text-muted" />
      ) : (
        <Avatar name={name} label={isLocal ? "You" : undefined} size={avatarSize} />
      )}

      {isScreen && isTrackReference(trackRef) && !compact ? <AnnotationLayer trackRef={trackRef} /> : null}

      {handPosition ? (
        <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-[8px] bg-accent px-2 py-1 text-13 font-semibold text-on-accent">
          <Hand aria-hidden className="size-3.5" />
          {handPosition}
        </span>
      ) : null}

      <button
        type="button"
        onClick={() => togglePin(key)}
        aria-label={pinned ? `Unpin ${label}` : `Pin ${label}`}
        aria-pressed={pinned}
        className={cn(
          "absolute right-2 top-2 grid size-9 place-items-center rounded-[10px] bg-chip text-text transition-opacity transition-lumio",
          pinned ? "opacity-100" : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100",
          compact && !pinned && "hidden group-hover:grid",
        )}
      >
        {pinned ? <PinOff aria-hidden className="size-4" /> : <Pin aria-hidden className="size-4" />}
      </button>

      <figcaption className="absolute bottom-3 left-3 max-w-[calc(100%-24px)]">
        <Chip>
          {!isScreen && micMuted ? <MicOff aria-hidden className="size-3.5 shrink-0 text-danger" /> : null}
          <span className="truncate">
            {label}
            {!isScreen && speaking ? " · speaking" : ""}
            {!isScreen && elsewhere ? ` · ${elsewhere}` : ""}
          </span>
        </Chip>
      </figcaption>

      {reactions.length > 0 ? (
        <div aria-hidden className="pointer-events-none absolute bottom-12 left-4 flex flex-col-reverse items-start gap-1">
          {reactions.slice(-3).map((reaction) => (
            <span key={reaction.id} className="lumio-float text-40 leading-none">
              {reaction.emoji}
            </span>
          ))}
        </div>
      ) : null}
    </figure>
  );
}

function rearCamera(trackRef: TrackReferenceOrPlaceholder): boolean {
  const track = isTrackReference(trackRef) ? trackRef.publication.track : undefined;
  return track instanceof LocalVideoTrack && facesAway(track);
}
