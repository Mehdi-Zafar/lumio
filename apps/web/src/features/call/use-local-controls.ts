import { useLocalParticipant, useRoomContext } from "@livekit/components-react";
import { ParticipantEvent, RoomEvent, type Room } from "livekit-client";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { announce } from "@/lib/announce";
import { toast } from "@/lib/toast";
import { platform } from "@/platform";
import { SOURCE, sourceAllowed, useCallInfo, useCallRooms } from "./call-context";
import { markSelfMute } from "./use-call-health";
import { useHandQueue } from "./use-participant-state";

function isUserCancel(error: unknown): boolean {
  return error instanceof Error && (error.name === "NotAllowedError" || error.name === "AbortError") && /denied|cancel|dismiss|Permission/i.test(error.message);
}

/** The sources this person may publish in `room`, following changes the host makes. */
function usePublishSources(room: Room): readonly number[] | undefined {
  const [sources, setSources] = useState(room.localParticipant.permissions?.canPublishSources);
  useEffect(() => {
    const read = () => setSources(room.localParticipant.permissions?.canPublishSources);
    read();
    room.localParticipant.on(ParticipantEvent.ParticipantPermissionsChanged, read);
    room.on(RoomEvent.Connected, read);
    return () => {
      room.localParticipant.off(ParticipantEvent.ParticipantPermissionsChanged, read);
      room.off(RoomEvent.Connected, read);
    };
  }, [room]);
  return sources;
}

/**
 * Every local media action in one place, used by the dock, the More menu and keyboard shortcuts. The camera
 * and screen belong to the room on the stage; the microphone follows the person into a huddle.
 */
export function useLocalControls() {
  const { code } = useCallInfo();
  const { voice } = useCallRooms();
  const { localParticipant, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
  const { localParticipant: speaker, isMicrophoneEnabled } = useLocalParticipant({ room: voice });
  const voiceSources = usePublishSources(voice);
  const stageSources = usePublishSources(useRoomContext());
  const hands = useHandQueue();
  const [busy, setBusy] = useState<"mic" | "camera" | "share" | "hand" | null>(null);

  const canUnmute = sourceAllowed(voiceSources, SOURCE.microphone);
  const canShare = sourceAllowed(stageSources, SOURCE.screenShare) && platform().supportsScreenShare();
  const handRaised = hands.order.has(localParticipant.identity);

  const toggleMic = useCallback(async () => {
    if (!isMicrophoneEnabled && !canUnmute) {
      toast("The host has turned off unmuting. Raise your hand to ask to speak.", "warning");
      return;
    }
    setBusy("mic");
    try {
      markSelfMute();
      await speaker.setMicrophoneEnabled(!isMicrophoneEnabled);
      announce(isMicrophoneEnabled ? "Microphone muted" : "Microphone on");
    } catch {
      toast("Your microphone could not start. Check it is connected and allowed.", "warning");
    } finally {
      setBusy(null);
    }
  }, [speaker, isMicrophoneEnabled, canUnmute]);

  const setMic = useCallback(
    async (on: boolean) => {
      if (on && !canUnmute) {
        return;
      }
      markSelfMute();
      await speaker.setMicrophoneEnabled(on).catch(() => undefined);
    },
    [speaker, canUnmute],
  );

  const toggleCamera = useCallback(async () => {
    setBusy("camera");
    try {
      markSelfMute();
      await localParticipant.setCameraEnabled(!isCameraEnabled);
      announce(isCameraEnabled ? "Camera off" : "Camera on");
    } catch {
      toast("Your camera could not start. Check it is connected and not used by another app.", "warning");
    } finally {
      setBusy(null);
    }
  }, [localParticipant, isCameraEnabled]);

  const toggleShare = useCallback(async () => {
    if (!isScreenShareEnabled && !canShare) {
      toast(platform().supportsScreenShare() ? "Only hosts can share their screen in this meeting." : "Screen sharing is not available on this device.", "warning");
      return;
    }
    setBusy("share");
    try {
      markSelfMute();
      await localParticipant.setScreenShareEnabled(!isScreenShareEnabled, platform().screenShareOptions());
      announce(isScreenShareEnabled ? "Stopped presenting" : "You are presenting");
    } catch (error) {
      if (!isUserCancel(error)) {
        toast("Screen sharing could not start.", "warning");
      }
    } finally {
      setBusy(null);
    }
  }, [localParticipant, isScreenShareEnabled, canShare]);

  const toggleHand = useCallback(async () => {
    setBusy("hand");
    try {
      await api(`/meetings/${code}/hand`, { method: "POST", body: { raised: !handRaised } });
      announce(handRaised ? "Hand lowered" : "Hand raised");
    } catch (error) {
      toast(error instanceof ApiError ? error.message : "Could not update your hand.", "warning");
    } finally {
      setBusy(null);
    }
  }, [code, handRaised]);

  return {
    busy,
    isMicrophoneEnabled,
    isCameraEnabled,
    isScreenShareEnabled,
    handRaised,
    canUnmute,
    canShare,
    toggleMic,
    setMic,
    toggleCamera,
    toggleShare,
    toggleHand,
  };
}
