import { useLocalParticipant, useLocalParticipantPermissions } from "@livekit/components-react";
import { useCallback, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { announce } from "@/lib/announce";
import { toast } from "@/lib/toast";
import { platform } from "@/platform";
import { SOURCE, sourceAllowed, useCallInfo } from "./call-context";
import { markSelfMute } from "./use-call-health";
import { useHandQueue } from "./use-participant-state";

function isUserCancel(error: unknown): boolean {
  return error instanceof Error && (error.name === "NotAllowedError" || error.name === "AbortError") && /denied|cancel|dismiss|Permission/i.test(error.message);
}

/** Every local media action in one place, used by the dock, the More menu and keyboard shortcuts. */
export function useLocalControls() {
  const { code } = useCallInfo();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
  const permissions = useLocalParticipantPermissions();
  const hands = useHandQueue();
  const [busy, setBusy] = useState<"mic" | "camera" | "share" | "hand" | null>(null);

  const sources = permissions?.canPublishSources;
  const canUnmute = sourceAllowed(sources, SOURCE.microphone);
  const canShare = sourceAllowed(sources, SOURCE.screenShare) && platform().supportsScreenShare();
  const handRaised = hands.order.has(localParticipant.identity);

  const toggleMic = useCallback(async () => {
    if (!isMicrophoneEnabled && !canUnmute) {
      toast("The host has turned off unmuting. Raise your hand to ask to speak.", "warning");
      return;
    }
    setBusy("mic");
    try {
      markSelfMute();
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
      announce(isMicrophoneEnabled ? "Microphone muted" : "Microphone on");
    } catch {
      toast("Your microphone could not start. Check it is connected and allowed.", "warning");
    } finally {
      setBusy(null);
    }
  }, [localParticipant, isMicrophoneEnabled, canUnmute]);

  const setMic = useCallback(
    async (on: boolean) => {
      if (on && !canUnmute) {
        return;
      }
      markSelfMute();
      await localParticipant.setMicrophoneEnabled(on).catch(() => undefined);
    },
    [localParticipant, canUnmute],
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
