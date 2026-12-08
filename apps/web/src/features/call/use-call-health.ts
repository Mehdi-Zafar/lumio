import { useRoomContext } from "@livekit/components-react";
import { ConnectionState, RoomEvent, Track, type Participant, type TrackPublication } from "livekit-client";
import { useEffect, useState } from "react";
import { announce } from "@/lib/announce";
import { toast } from "@/lib/toast";

/** Set just before the user mutes themselves, so a server-side mute can be told apart and explained. */
let selfMuteAt = 0;
export function markSelfMute(): void {
  selfMuteAt = Date.now();
}

/** Tracks reconnection so the UI can show a banner, and confirms when the call is back. */
export function useReconnecting(): boolean {
  const room = useRoomContext();
  const [reconnecting, setReconnecting] = useState(room.state === ConnectionState.Reconnecting);
  useEffect(() => {
    const onReconnecting = () => {
      setReconnecting(true);
      announce("Connection lost. Reconnecting…");
    };
    const onReconnected = () => {
      setReconnecting(false);
      toast("Back in the meeting", "success");
    };
    room.on(RoomEvent.Reconnecting, onReconnecting).on(RoomEvent.SignalReconnecting, onReconnecting).on(RoomEvent.Reconnected, onReconnected);
    return () => {
      room.off(RoomEvent.Reconnecting, onReconnecting).off(RoomEvent.SignalReconnecting, onReconnecting).off(RoomEvent.Reconnected, onReconnected);
    };
  }, [room]);
  return reconnecting;
}

/** Tells people when a host muted them or stopped their video or screen share. */
export function useHostMuteNotice(): void {
  const room = useRoomContext();
  useEffect(() => {
    const onMuted = (publication: TrackPublication, participant: Participant) => {
      if (!participant.isLocal || Date.now() - selfMuteAt < 1500) {
        return;
      }
      const what =
        publication.source === Track.Source.Microphone
          ? "muted you"
          : publication.source === Track.Source.Camera
            ? "stopped your video"
            : "stopped your screen share";
      toast(`A host ${what}`, "warning");
      announce(`A host ${what}`);
      if (publication.source === Track.Source.ScreenShare) {
        // A muted share would leave a frozen frame; stop presenting instead.
        markSelfMute();
        void room.localParticipant.setScreenShareEnabled(false);
      }
    };
    const onUnpublished = (publication: TrackPublication) => {
      if (publication.source === Track.Source.ScreenShare && Date.now() - selfMuteAt > 1500) {
        onMuted(publication, room.localParticipant);
      }
    };
    room.on(RoomEvent.TrackMuted, onMuted);
    room.on(RoomEvent.LocalTrackUnpublished, onUnpublished);
    return () => {
      room.off(RoomEvent.TrackMuted, onMuted);
      room.off(RoomEvent.LocalTrackUnpublished, onUnpublished);
    };
  }, [room]);
}

const deviceLabel: Record<"audioinput" | "videoinput", string> = { audioinput: "microphone", videoinput: "camera" };

/** When the microphone or camera in use is unplugged, moves to the system default and says so. */
export function useDeviceGuard(): void {
  const room = useRoomContext();
  useEffect(() => {
    const onChange = async () => {
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      for (const kind of ["audioinput", "videoinput"] as const) {
        const source = kind === "audioinput" ? Track.Source.Microphone : Track.Source.Camera;
        const publication = room.localParticipant.getTrackPublication(source);
        const active = room.getActiveDevice(kind);
        if (!publication?.track || !active || active === "default") {
          continue;
        }
        const ofKind = devices.filter((device) => device.kind === kind && device.deviceId !== "");
        if (ofKind.some((device) => device.deviceId === active)) {
          continue;
        }
        const fallback = ofKind.find((device) => device.deviceId === "default") ?? ofKind[0];
        if (!fallback) {
          toast(`Your ${deviceLabel[kind]} was disconnected.`, "warning");
          continue;
        }
        const switched = await room.switchActiveDevice(kind, fallback.deviceId).catch(() => false);
        toast(
          switched ? `Your ${deviceLabel[kind]} was disconnected. Switched to ${fallback.label || "the default"}.` : `Your ${deviceLabel[kind]} was disconnected.`,
          "warning",
        );
      }
    };
    const handler = () => void onChange();
    room.on(RoomEvent.MediaDevicesChanged, handler);
    return () => {
      room.off(RoomEvent.MediaDevicesChanged, handler);
    };
  }, [room]);
}
