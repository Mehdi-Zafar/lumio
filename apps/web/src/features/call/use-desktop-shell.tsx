import { RoomEvent, type Room } from "livekit-client";
import { useEffect, useMemo, useRef, useState } from "react";
import { announce } from "@/lib/announce";
import { platform } from "@/platform";
import { useCallInfo, useCallRooms } from "./call-context";
import type { useLocalControls } from "./use-local-controls";

/** Who is speaking in `room` right now, by name; "You" for the local participant. */
function useSpeakerName(room: Room): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      const speaker = room.activeSpeakers.find((participant) => !participant.isAgent);
      setName(speaker ? (speaker.isLocal ? "You" : speaker.name || "Someone") : null);
    };
    read();
    room.on(RoomEvent.ActiveSpeakersChanged, read);
    return () => {
      room.off(RoomEvent.ActiveSpeakersChanged, read);
    };
  }, [room]);
  return name;
}

/**
 * Desktop app only: keeps the tray, the mini window and the global shortcuts in step with the call, and
 * carries out what they ask. Mounted only where the platform is the desktop one.
 */
export function DesktopCallShell({ controls }: { controls: ReturnType<typeof useLocalControls> }) {
  const { title, code } = useCallInfo();
  const { main, voice } = useCallRooms();
  const speaker = useSpeakerName(voice);
  const startedAt = useMemo(() => Date.now(), []);
  const latest = useRef(controls);
  latest.current = controls;
  const { isMicrophoneEnabled, isCameraEnabled } = controls;

  useEffect(() => () => platform().reportCall(null), []);

  useEffect(() => {
    platform().reportCall({ title, code, muted: !isMicrophoneEnabled, cameraOn: isCameraEnabled, speaker, startedAt });
  }, [title, code, isMicrophoneEnabled, isCameraEnabled, speaker, startedAt]);

  useEffect(
    () =>
      platform().onCallCommand((command) => {
        if (command === "toggle-mute") {
          void latest.current.toggleMic();
        } else if (command === "toggle-camera") {
          void latest.current.toggleCamera();
        } else {
          announce("Leaving the meeting");
          void main.disconnect();
        }
      }),
    [main],
  );
  return null;
}
