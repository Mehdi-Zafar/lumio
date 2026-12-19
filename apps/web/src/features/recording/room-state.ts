import { useRoomInfo } from "@livekit/components-react";
import { parseRoomState, type RoomState } from "@lumio/shared";
import { useCallRooms } from "@/features/call/call-context";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";

/** What the server tells everyone in the meeting: recording, transcription, the assistant and breakout rooms. */
export function useRoomState(): RoomState {
  // Always the main room, even while this person is in a breakout room.
  const { metadata } = useRoomInfo({ room: useCallRooms().main });
  return parseRoomState(metadata);
}

async function hostRequest(path: string, method: "POST" | "DELETE", body: unknown, failure: string): Promise<boolean> {
  try {
    await api(path, { method, ...(body === undefined ? {} : { body }) });
    return true;
  } catch (error) {
    toast(error instanceof ApiError ? error.message : failure, "warning");
    return false;
  }
}

export function startRecording(code: string): Promise<boolean> {
  return hostRequest(`/meetings/${code}/recording`, "POST", undefined, "Recording could not start.");
}

export function stopRecording(code: string): Promise<boolean> {
  return hostRequest(`/meetings/${code}/recording`, "DELETE", undefined, "Recording could not be stopped.");
}

export function setTranscription(code: string, enabled: boolean): Promise<boolean> {
  return hostRequest(`/meetings/${code}/transcription`, "POST", { enabled }, "Transcription could not be changed.");
}

export function setAssistant(code: string, enabled: boolean): Promise<boolean> {
  return hostRequest(`/meetings/${code}/assistant`, "POST", { enabled }, "The assistant could not be changed.");
}
