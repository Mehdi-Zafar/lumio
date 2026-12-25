import type { Database } from "@lumio/db";
import {
  AppError,
  HAND_ATTRIBUTE,
  isHostRole,
  type HostAction,
  type MeetingSettings,
  type ParticipantMetadata,
  type ParticipantRole,
  type SideRoomRef,
} from "@lumio/shared";
import { TrackSource, type ParticipantInfo } from "livekit-server-sdk";
import type { LiveKit } from "../livekit";
import type { Lobby } from "./lobby";
import { savedHostRole, setCohost, settingsOf, type MeetingRow } from "./meetings";
import { allowedSources, permissionFor } from "./permissions";

const sourcesForKind: Record<"audio" | "video" | "screen", TrackSource[]> = {
  audio: [TrackSource.MICROPHONE],
  video: [TrackSource.CAMERA],
  screen: [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
};

/** True when the media server already lets `info` publish exactly `sources`. */
function samePublishing(info: ParticipantInfo, sources: TrackSource[]): boolean {
  const permission = info.permission;
  if (!permission || permission.canPublish !== sources.length > 0) {
    return false;
  }
  return (
    sources.length === 0 ||
    (permission.canPublishSources.length === sources.length &&
      sources.every((source) => permission.canPublishSources.includes(source)))
  );
}

export function createModeration(db: Database, livekit: LiveKit, lobby: Lobby) {
  function roleOf(info: ParticipantInfo): ParticipantRole {
    return livekit.metadataOf(info)?.role ?? "participant";
  }

  /**
   * Sets a participant's permissions and mutes any live track from a source they just lost, so a revoked
   * permission takes effect immediately rather than only for the next publish.
   */
  async function enforce(
    row: MeetingRow,
    info: ParticipantInfo,
    role: ParticipantRole,
    settings: MeetingSettings,
    canSpeak: boolean,
    metadata?: ParticipantMetadata,
  ): Promise<void> {
    const away = metadata ? metadata.away : livekit.metadataOf(info)?.away;
    const allowed = allowedSources(role, settings, canSpeak, away);
    const revoked = info.tracks.filter((track) => !track.muted && !allowed.includes(track.source));
    // Mute first: with LiveKit 1.13 a mute sent after the permission change never reached the client (seen in e2e).
    await Promise.all(revoked.map((track) => livekit.rooms.mutePublishedTrack(row.id, info.identity, track.sid, true)));
    await livekit.updateParticipant(row.id, info.identity, {
      ...(metadata ? { metadata } : {}),
      permission: permissionFor(role, settings, canSpeak, away),
    });
  }

  /** Marks someone as in a side room (or back), and narrows or restores what they may send here. */
  async function setAway(row: MeetingRow, identity: string, away: SideRoomRef | null): Promise<void> {
    const target = await requireTarget(row, identity);
    const current = livekit.metadataOf(target) ?? { role: "participant" as const, userId: identity };
    const { away: _previous, ...rest } = current;
    const next: ParticipantMetadata = away ? { ...rest, away } : rest;
    await enforce(row, target, next.role, settingsOf(row), next.canSpeak === true, next);
  }

  /** Re-applies permissions to everyone connected, e.g. after the host changes meeting settings. */
  async function applySettingsToRoom(row: MeetingRow, settings: MeetingSettings): Promise<void> {
    const connected = await livekit.participants(row.id);
    await Promise.all(
      connected.map(async (info) => {
        const metadata = livekit.metadataOf(info);
        if (!metadata) {
          return;
        }
        await enforce(row, info, metadata.role, settings, metadata.canSpeak === true);
      }),
    );
  }

  async function requireTarget(row: MeetingRow, identity: string): Promise<ParticipantInfo> {
    const target = await livekit.findParticipant(row.id, identity);
    if (!target) {
      throw new AppError("not_found", "That person is no longer in the meeting.");
    }
    return target;
  }

  /** Runs a host action. The caller has already checked that `actorRole` is host or co-host. */
  async function act(row: MeetingRow, actorRole: ParticipantRole, identity: string, action: HostAction): Promise<void> {
    if (!isHostRole(actorRole)) {
      throw new AppError("forbidden", "Only hosts can do that.");
    }
    const target = await requireTarget(row, identity);
    const targetRole = roleOf(target);
    if (targetRole === "host" && actorRole !== "host") {
      throw new AppError("forbidden", "Co-hosts cannot change the host.");
    }
    const settings = settingsOf(row);
    const metadata = livekit.metadataOf(target) ?? { role: targetRole, userId: identity };

    switch (action.action) {
      case "mute": {
        const sources = sourcesForKind[action.kind];
        const tracks = target.tracks.filter((track) => sources.includes(track.source) && !track.muted);
        await Promise.all(tracks.map((track) => livekit.rooms.mutePublishedTrack(row.id, identity, track.sid, true)));
        return;
      }
      case "remove": {
        if (targetRole === "host") {
          throw new AppError("forbidden", "The host cannot be removed.");
        }
        await lobby.markRemoved(row.id, identity);
        await livekit.rooms.removeParticipant(row.id, identity);
        return;
      }
      case "set-role": {
        if (actorRole !== "host") {
          throw new AppError("forbidden", "Only the host can change roles.");
        }
        if (targetRole === "host") {
          throw new AppError("bad_request", "The host already has every permission.");
        }
        const nextRole: ParticipantRole =
          action.role === "cohost" ? "cohost" : metadata.role === "guest" || targetRole === "guest" ? "guest" : "participant";
        await setCohost(db, row.id, identity, action.role === "cohost");
        const nextMetadata = { ...metadata, role: nextRole };
        await enforce(row, target, nextRole, settings, nextMetadata.canSpeak === true, nextMetadata);
        return;
      }
      case "allow-speak": {
        const nextMetadata = { ...metadata, canSpeak: action.allowed };
        await enforce(row, target, metadata.role, settings, action.allowed, nextMetadata);
        return;
      }
      case "lower-hand":
        await livekit.updateParticipant(row.id, identity, { attributes: { [HAND_ATTRIBUTE]: "" } });
        return;
    }
  }

  /**
   * Checks someone who has just connected. A token stays valid until it expires and LiveKit does not revoke it, so
   * an old one could bring back a removed person, or rights the host has taken away since. Returns false when
   * they were turned away.
   */
  async function arrived(row: MeetingRow, identity: string): Promise<boolean> {
    const role = await savedHostRole(db, row, identity);
    if (role !== "host" && (await lobby.isRemoved(row.id, identity))) {
      await livekit.rooms.removeParticipant(row.id, identity).catch(() => {});
      return false;
    }
    const info = await livekit.findParticipant(row.id, identity);
    const metadata = info ? livekit.metadataOf(info) : null;
    if (!info || !metadata) {
      return true;
    }
    const current = role ?? (isHostRole(metadata.role) ? "participant" : metadata.role);
    const settings = settingsOf(row);
    const canSpeak = metadata.canSpeak === true;
    const allowed = allowedSources(current, settings, canSpeak, metadata.away);
    if (current !== metadata.role || !samePublishing(info, allowed)) {
      await enforce(row, info, current, settings, canSpeak, { ...metadata, role: current });
    }
    return true;
  }

  /** Raises or lowers the caller's own hand. The time it was raised orders the speaker queue. */
  async function setHand(row: MeetingRow, identity: string, raised: boolean): Promise<void> {
    await requireTarget(row, identity);
    await livekit.updateParticipant(row.id, identity, {
      attributes: { [HAND_ATTRIBUTE]: raised ? String(Date.now()) : "" },
    });
  }

  async function endForAll(row: MeetingRow): Promise<void> {
    try {
      await livekit.rooms.deleteRoom(row.id);
    } catch {
      // Room already gone.
    }
  }

  /**
   * Keeps the meeting runnable when the host leaves: if no host or co-host is still connected, the person who
   * has been in the call longest becomes co-host.
   */
  async function handleDeparture(row: MeetingRow, leavingIdentity: string): Promise<string | null> {
    const remaining = (await livekit.participants(row.id)).filter((info) => info.identity !== leavingIdentity);
    if (remaining.length === 0 || remaining.some((info) => isHostRole(roleOf(info)))) {
      return null;
    }
    const longest = [...remaining].sort((a, b) => Number(a.joinedAtMs - b.joinedAtMs))[0];
    if (!longest) {
      return null;
    }
    const metadata = livekit.metadataOf(longest) ?? { role: "participant" as const, userId: longest.identity };
    const promoted = { ...metadata, role: "cohost" as const };
    await setCohost(db, row.id, longest.identity, true);
    await livekit.updateParticipant(row.id, longest.identity, {
      metadata: promoted,
      permission: permissionFor("cohost", settingsOf(row), true, promoted.away),
    });
    return longest.identity;
  }

  return { applySettingsToRoom, act, arrived, setAway, setHand, endForAll, handleDeparture };
}

export type Moderation = ReturnType<typeof createModeration>;
