import { useParticipantInfo, useParticipants } from "@livekit/components-react";
import { HAND_ATTRIBUTE, parseParticipantMetadata, type ParticipantRole } from "@lumio/shared";
import { RoomEvent, type Participant } from "livekit-client";
import { createContext, useContext, useMemo } from "react";
import { handQueue } from "./stage-logic";

const participantEvents = [
  RoomEvent.ParticipantConnected,
  RoomEvent.ParticipantDisconnected,
  RoomEvent.ParticipantAttributesChanged,
  RoomEvent.ParticipantMetadataChanged,
  RoomEvent.ParticipantNameChanged,
  RoomEvent.ConnectionStateChanged,
];

/** Everyone in the call (not the transcription agent), re-rendering on joins, leaves, name, metadata and attribute changes. */
export function useRoomParticipants(): Participant[] {
  const all = useParticipants({ updateOnlyOn: participantEvents });
  return useMemo(() => all.filter((participant) => !participant.isAgent), [all]);
}

/** The server-assigned role of a participant (live: it changes when someone is made co-host). */
export function useRole(participant: Participant): ParticipantRole {
  const { metadata } = useParticipantInfo({ participant });
  return parseParticipantMetadata(metadata)?.role ?? "participant";
}

export function roleOf(participant: Participant): ParticipantRole {
  return parseParticipantMetadata(participant.metadata)?.role ?? "participant";
}

export function canSpeakOf(participant: Participant): boolean {
  return parseParticipantMetadata(participant.metadata)?.canSpeak === true;
}

export function handRaisedAt(participant: Participant): number | null {
  const value = Number(participant.attributes[HAND_ATTRIBUTE] ?? "");
  return Number.isFinite(value) && value > 0 ? value : null;
}

export type HandQueue = { order: Map<string, number>; entries: Array<{ identity: string; name: string; at: number }> };

/** Raised hands in the order they went up (the speaker queue). */
export function useHandQueueValue(participants: Participant[]): HandQueue {
  return useMemo(() => {
    const entries = participants
      .map((participant) => ({ identity: participant.identity, name: participant.name || participant.identity, at: handRaisedAt(participant) }))
      .filter((entry): entry is { identity: string; name: string; at: number } => entry.at !== null)
      .sort((a, b) => a.at - b.at);
    return { order: handQueue(entries), entries };
  }, [participants]);
}

export const HandQueueContext = createContext<HandQueue>({ order: new Map(), entries: [] });

export function useHandQueue(): HandQueue {
  return useContext(HandQueueContext);
}
