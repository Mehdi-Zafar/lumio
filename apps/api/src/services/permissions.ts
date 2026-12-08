import { isHostRole, type MeetingSettings, type ParticipantRole } from "@lumio/shared";
import { TrackSource, type ParticipantPermission } from "livekit-server-sdk";

/**
 * Which media sources a participant may publish. This is the server-side enforcement of host settings:
 * LiveKit rejects (and stops) tracks from sources not in this list.
 */
export function allowedSources(role: ParticipantRole, settings: MeetingSettings, canSpeak: boolean): TrackSource[] {
  const host = isHostRole(role);
  const sources: TrackSource[] = [TrackSource.CAMERA];
  if (host || settings.allowUnmute || canSpeak) {
    sources.push(TrackSource.MICROPHONE);
  }
  if (host || settings.screenShare === "everyone") {
    sources.push(TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO);
  }
  return sources;
}

/** Full permission set (LiveKit replaces permissions atomically, so every field is sent). */
export function permissionFor(
  role: ParticipantRole,
  settings: MeetingSettings,
  canSpeak: boolean,
): Partial<ParticipantPermission> {
  return {
    canSubscribe: true,
    canPublish: true,
    canPublishData: true,
    canPublishSources: allowedSources(role, settings, canSpeak),
    canUpdateMetadata: false,
    hidden: false,
  };
}
