import { facingModeFromLocalTrack, type LocalVideoTrack } from "livekit-client";
import { useDevices } from "./use-devices";
import { VIDEO_CAPTURE } from "./use-preview-tracks";

/** Whether this is a phone or tablet with a second camera to turn to. */
export function useCanFlipCamera(permissionKey: string): boolean {
  const cameras = useDevices("videoinput", permissionKey);
  return window.matchMedia("(pointer: coarse)").matches && cameras.length > 1;
}

/** Whether the picture comes from the camera that faces away from the person, which must not be mirrored. */
export function facesAway(track: LocalVideoTrack): boolean {
  return facingModeFromLocalTrack(track).facingMode === "environment";
}

/** Switches between the front and back camera, keeping the same track (and any background on it). */
export async function flipCamera(track: LocalVideoTrack): Promise<string | undefined> {
  await track.restartTrack({ ...VIDEO_CAPTURE, facingMode: facesAway(track) ? "user" : "environment" });
  return track.mediaStreamTrack.getSettings().deviceId;
}
