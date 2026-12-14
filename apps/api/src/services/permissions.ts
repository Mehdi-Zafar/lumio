import { isHostRole, type MeetingSettings, type ParticipantRole, type SideRoomRef } from "@lumio/shared";
import { TrackSource, type ParticipantPermission } from "livekit-server-sdk";

/**
 * Which media sources a participant may publish. This is the server-side enforcement of host settings:
 * LiveKit rejects (and stops) tracks from sources not in this list.
 *
 * `away` narrows what they may send to the *main* room: nothing while in a breakout room, and no microphone
 * while in a side huddle, so a private conversation cannot leak into the meeting or its recording.
 */
export function allowedSources(
  role: ParticipantRole,
  settings: MeetingSettings,
  canSpeak: boolean,
  away?: SideRoomRef,
): TrackSource[] {
  if (away?.kind === "breakout") {
    return [];
  }
  const host = isHostRole(role);
  const sources: TrackSource[] = [TrackSource.CAMERA];
  if ((host || settings.allowUnmute || canSpeak) && away?.kind !== "huddle") {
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
  away?: SideRoomRef,
): Partial<ParticipantPermission> {
  const sources = allowedSources(role, settings, canSpeak, away);
  return {
    canSubscribe: true,
    // LiveKit reads an empty source list as "anything", so publishing is switched off outright instead.
    canPublish: sources.length > 0,
    canPublishData: true,
    canPublishSources: sources,
    canUpdateMetadata: false,
    hidden: false,
  };
}
