import { useSpeakingParticipants, useTracks, type TrackReferenceOrPlaceholder } from "@livekit/components-react";
import { Track } from "livekit-client";
import { useMemo, useRef } from "react";
import { useCallUi } from "./call-store";
import { pickMain, resolveLayout, type ResolvedLayout } from "./stage-logic";

export const trackKey = (trackRef: TrackReferenceOrPlaceholder) => `${trackRef.participant.identity}:${trackRef.source}`;

export type StageModel = {
  layout: ResolvedLayout;
  all: TrackReferenceOrPlaceholder[];
  main: TrackReferenceOrPlaceholder | null;
  others: TrackReferenceOrPlaceholder[];
};

/** Selects what the stage shows: every camera (or placeholder) plus every screen share, and who is main. */
export function useStage(): StageModel {
  const allTracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );
  // The transcription agent listens; it has no tile.
  const tracks = useMemo(() => allTracks.filter((t) => !t.participant.isAgent), [allTracks]);
  const speaking = useSpeakingParticipants();
  const mode = useCallUi((state) => state.layout);
  const pinned = useCallUi((state) => state.pinned);
  const previous = useRef<string | null>(null);

  return useMemo(() => {
    const screens = tracks.filter((t) => t.source === Track.Source.ScreenShare);
    const cameras = tracks.filter((t) => t.source === Track.Source.Camera);
    // Remote people first, yourself last.
    const orderedCameras = [...cameras.filter((t) => !t.participant.isLocal), ...cameras.filter((t) => t.participant.isLocal)];
    const all = [...screens, ...orderedCameras];
    const keys = all.map(trackKey);
    const self = cameras.find((t) => t.participant.isLocal);
    const loudestRemote = speaking.find((participant) => !participant.isLocal);
    const mainKey = pickMain({
      pinned,
      keys,
      screenKeys: screens.map(trackKey),
      speakingRemoteKey: loudestRemote ? `${loudestRemote.identity}:${Track.Source.Camera}` : null,
      previousKey: previous.current,
      firstRemoteKey: orderedCameras[0] && !orderedCameras[0].participant.isLocal ? trackKey(orderedCameras[0]) : null,
      localKey: self ? trackKey(self) : null,
    });
    if (mainKey && !mainKey.endsWith(Track.Source.ScreenShare)) {
      previous.current = mainKey;
    }
    const main = all.find((t) => trackKey(t) === mainKey) ?? null;
    const others = all.filter((t) => t !== main);
    return { layout: resolveLayout(mode, all.length, screens.length > 0), all, main, others };
  }, [tracks, speaking, mode, pinned]);
}
