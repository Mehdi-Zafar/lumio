import type { Room } from "livekit-client";
import { createContext, useContext } from "react";

export type CallInfo = {
  code: string;
  meetingId: string;
  title: string;
  /** The meeting's chat conversation. */
  conversationId: string;
  /** Set when this call was started by ringing people from chat (the caller's view). */
  callId: string | null;
  /** The key of an end-to-end encrypted meeting; null for an ordinary one. Never sent to the server. */
  encryptionKey: string | null;
};

export const CallContext = createContext<CallInfo | null>(null);

export function useCallInfo(): CallInfo {
  const info = useContext(CallContext);
  if (!info) {
    throw new Error("useCallInfo must be used inside a call");
  }
  return info;
}

export type CallRooms = {
  /** The meeting itself: connected for the whole call, whatever side room someone steps into. */
  main: Room;
  /** Where this person's microphone goes: the main room, or the breakout room or huddle they are in. */
  voice: Room;
};

export const CallRoomsContext = createContext<CallRooms | null>(null);

export function useCallRooms(): CallRooms {
  const rooms = useContext(CallRoomsContext);
  if (!rooms) {
    throw new Error("useCallRooms must be used inside a call");
  }
  return rooms;
}

/** LiveKit TrackSource values as they appear in client-side participant permissions. */
export const SOURCE = { camera: 1, microphone: 2, screenShare: 3 } as const;

export function sourceAllowed(sources: readonly number[] | undefined, source: number): boolean {
  // An empty list means "no restriction" in LiveKit.
  return !sources || sources.length === 0 || sources.includes(source);
}
