import { isTrackReference, useIsMuted, useIsSpeaking, VideoTrack, type TrackReferenceOrPlaceholder } from "@livekit/components-react";
import { Avatar, Chip, cn, tileColorClass } from "@lumio/ui";
import { Track } from "livekit-client";
import { MicOff } from "lucide-react";
import type { CSSProperties } from "react";

type Props = {
  trackRef: TrackReferenceOrPlaceholder;
  className?: string;
  style?: CSSProperties;
  /** Size of the placeholder avatar. */
  avatarSize?: "md" | "lg" | "xl";
};

export function ParticipantTile({ trackRef, className, style, avatarSize = "lg" }: Props) {
  const participant = trackRef.participant;
  const speaking = useIsSpeaking(participant);
  const micMuted = useIsMuted({ participant, source: Track.Source.Microphone });
  const isLocal = participant.isLocal;
  const name = participant.name || participant.identity;
  const label = isLocal ? "You" : name;
  const hasVideo = isTrackReference(trackRef) && !trackRef.publication.isMuted && trackRef.publication.isSubscribed !== false;
  const isScreen = trackRef.source === Track.Source.ScreenShare;

  return (
    <figure
      data-testid="participant-tile"
      data-identity={participant.identity}
      data-speaking={speaking || undefined}
      aria-label={`${label}${speaking ? ", speaking" : ""}${micMuted ? ", muted" : ""}`}
      className={cn(
        "relative m-0 grid min-h-0 min-w-0 place-items-center overflow-hidden rounded-tile transition-shadow transition-lumio",
        tileColorClass(participant.identity),
        speaking && "speaker-glow",
        className,
      )}
      style={style}
    >
      {hasVideo ? (
        <VideoTrack
          trackRef={trackRef}
          className={cn("absolute inset-0 size-full", isScreen ? "object-contain" : "object-cover")}
          style={isLocal && !isScreen ? { transform: "scaleX(-1)" } : undefined}
        />
      ) : (
        <Avatar name={name} label={isLocal ? "You" : undefined} size={avatarSize} />
      )}
      <figcaption className="absolute bottom-3 left-3 max-w-[calc(100%-24px)]">
        <Chip>
          {micMuted ? <MicOff aria-hidden className="size-3.5 shrink-0 text-danger" /> : null}
          <span className="truncate">
            {label}
            {speaking ? " · speaking" : ""}
          </span>
        </Chip>
      </figcaption>
    </figure>
  );
}
