import { useTracks } from "@livekit/components-react";
import { Track } from "livekit-client";
import { fitGrid } from "./grid-fit";
import { ParticipantTile } from "./ParticipantTile";
import { useElementSize } from "./use-element-size";

const GAP = 16;

/** Basic grid: every participant's camera (or a placeholder), local participant last, sized to fit. */
export function Stage() {
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  const ordered = [...tracks.filter((t) => !t.participant.isLocal), ...tracks.filter((t) => t.participant.isLocal)];
  const { ref, width, height } = useElementSize<HTMLDivElement>();
  const fit = fitGrid(ordered.length, width, height, GAP);

  return (
    <div ref={ref} className="flex size-full min-h-0 flex-wrap content-center justify-center" style={{ gap: GAP }}>
      {width > 0
        ? ordered.map((trackRef) => (
            <ParticipantTile
              key={`${trackRef.participant.identity}-${trackRef.source}`}
              trackRef={trackRef}
              avatarSize={fit.tileHeight > 320 ? "xl" : fit.tileHeight > 140 ? "lg" : "md"}
              style={{ width: fit.tileWidth, height: fit.tileHeight }}
            />
          ))
        : null}
    </div>
  );
}
