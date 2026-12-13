import { useRoomInfo } from "@livekit/components-react";
import { parseRoomState, type RoomState } from "@lumio/shared";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";

/** Whether this call is being recorded or transcribed, as the server tells everyone in the room. */
export function useRoomState(): RoomState {
  const { metadata } = useRoomInfo();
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
