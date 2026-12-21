import { useRoomContext } from "@livekit/components-react";
import { RoomEvent, Track, type LocalTrackPublication, type LocalVideoTrack } from "livekit-client";
import { useEffect } from "react";
import { backgroundEffectsSupported, setBackground } from "./background";
import { loadDevicePrefs } from "./device-prefs";

/** Keeps the chosen background on the camera, including one first turned on during the call or in a breakout room. */
export function useCallBackground(): void {
  const room = useRoomContext();
  useEffect(() => {
    if (!backgroundEffectsSupported()) {
      return;
    }
    const apply = (publication: LocalTrackPublication) => {
      const background = loadDevicePrefs().background;
      if (publication.source === Track.Source.Camera && publication.track && background !== "none") {
        void setBackground(publication.track as LocalVideoTrack, background).catch(() => undefined);
      }
    };
    room.on(RoomEvent.LocalTrackPublished, apply);
    // The camera may already be on by the time this runs.
    const current = room.localParticipant.getTrackPublication(Track.Source.Camera);
    if (current) {
      apply(current);
    }
    return () => {
      room.off(RoomEvent.LocalTrackPublished, apply);
    };
  }, [room]);
}
