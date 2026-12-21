import { useLocalParticipant } from "@livekit/components-react";
import { Track, type LocalVideoTrack } from "livekit-client";
import { flipCamera, useCanFlipCamera } from "@/features/media/camera-flip";
import { loadDevicePrefs, saveDevicePrefs } from "@/features/media/device-prefs";
import { toast } from "@/lib/toast";

/** Turns the camera round during a call. Null when there is nothing to turn to. */
export function useCameraFlip(): (() => Promise<void>) | null {
  const { localParticipant, isCameraEnabled } = useLocalParticipant();
  const canFlip = useCanFlipCamera(String(isCameraEnabled));
  if (!canFlip || !isCameraEnabled) {
    return null;
  }
  return async () => {
    const track = localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
    if (!track) {
      return;
    }
    try {
      const videoDeviceId = await flipCamera(track);
      saveDevicePrefs({ ...loadDevicePrefs(), videoDeviceId });
    } catch {
      toast("The other camera could not start.", "warning");
    }
  };
}
