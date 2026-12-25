import type { JoinResponse } from "@lumio/shared";
import { ConnectionError, ConnectionErrorReason, DisconnectReason, RoomEvent, Track, VideoPresets, type Room, type RoomOptions } from "livekit-client";
import { useEffect, useState } from "react";
import { createRoom } from "@/features/encryption/room";
import { AUDIO_CAPTURE, VIDEO_CAPTURE } from "@/features/media/use-preview-tracks";
import type { JoinChoices } from "@/features/prejoin/PreJoin";
import { toast } from "@/lib/toast";

export type CallEnd =
  | { kind: "left" }
  | { kind: "duplicate" }
  | { kind: "removed" }
  | { kind: "ended" }
  | { kind: "failed"; message: string };

export type CallStatus = { phase: "connecting" } | { phase: "connected" } | { phase: "ended"; end: CallEnd };

export const roomOptions: RoomOptions = {
  adaptiveStream: true,
  dynacast: true,
  publishDefaults: {
    simulcast: true,
    videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
    red: true,
    dtx: true,
  },
  audioCaptureDefaults: AUDIO_CAPTURE,
  videoCaptureDefaults: VIDEO_CAPTURE,
};

function endFor(reason: DisconnectReason | undefined): CallEnd {
  switch (reason) {
    case DisconnectReason.CLIENT_INITIATED:
      return { kind: "left" };
    case DisconnectReason.DUPLICATE_IDENTITY:
      return { kind: "duplicate" };
    case DisconnectReason.PARTICIPANT_REMOVED:
      return { kind: "removed" };
    case DisconnectReason.ROOM_DELETED:
      return { kind: "ended" };
    default:
      return { kind: "failed", message: "The connection to the meeting was lost and could not be restored." };
  }
}

/** Waits before each new attempt to connect. A busy media server refuses a join for a moment, then accepts it. */
const RETRY_DELAYS_MS = [1000, 2500];

/** Connects, trying again after a refusal that may pass. `isCancelled` stops it once the caller has gone. */
async function connectWithRetry(room: Room, join: JoinResponse, isCancelled: () => boolean): Promise<void> {
  for (const delay of [...RETRY_DELAYS_MS, null]) {
    try {
      await room.connect(join.serverUrl, join.token);
      return;
    } catch (error) {
      const refused = error instanceof ConnectionError && error.reason === ConnectionErrorReason.NotAllowed;
      if (delay === null || refused || isCancelled()) {
        throw error;
      }
      await new Promise((resolve) => window.setTimeout(resolve, delay));
      if (isCancelled()) {
        throw error;
      }
    }
  }
}

/**
 * Owns the LiveKit Room for one call: connects, publishes the pre-join tracks (so the camera never blinks
 * off between screens), applies the chosen speaker, and reports how the call ended.
 */
export function useCallRoom(join: JoinResponse, choices: JoinChoices) {
  const [{ room, ready }] = useState(() => createRoom(roomOptions, choices.encryptionKey));
  const [status, setStatus] = useState<CallStatus>({ phase: "connecting" });

  useEffect(() => {
    let cancelled = false;
    let joined = false;
    const onDisconnected = (reason?: DisconnectReason) => {
      // Before the first connection this only means that one attempt failed; `connect` decides what follows.
      if (joined) {
        setStatus({ phase: "ended", end: endFor(reason) });
      }
    };
    room.on(RoomEvent.Disconnected, onDisconnected);

    const connect = async () => {
      try {
        await ready();
        await connectWithRetry(room, join, () => cancelled);
      } catch {
        if (!cancelled) {
          const message = "We could not connect to the meeting. Check your network and try again.";
          setStatus({ phase: "ended", end: { kind: "failed", message } });
        }
        return;
      }
      if (cancelled) {
        return;
      }
      joined = true;
      setStatus({ phase: "connected" });
      try {
        await publishChoices(room, choices);
      } catch {
        // Being in the meeting without a camera or microphone is better than being thrown out of it.
        if (!cancelled) {
          toast("You joined, but your camera or microphone could not start.", "warning");
        }
      }
    };
    // Deferred so React StrictMode's immediate mount/unmount cycle never opens a connection.
    const timer = window.setTimeout(() => void connect(), 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      room.off(RoomEvent.Disconnected, onDisconnected);
      void room.disconnect();
    };
  }, [room, ready, join, choices]);

  return { room, status };
}

async function publishChoices(room: Room, choices: JoinChoices): Promise<void> {
  const local = room.localParticipant;
  if (choices.audioTrack) {
    await local.publishTrack(choices.audioTrack, { source: Track.Source.Microphone });
    if (!choices.audioEnabled) {
      await choices.audioTrack.mute();
    }
  } else if (choices.audioEnabled) {
    await local.setMicrophoneEnabled(true, choices.audioDeviceId ? { deviceId: choices.audioDeviceId } : undefined);
  }

  if (choices.videoTrack && choices.videoEnabled) {
    await local.publishTrack(choices.videoTrack, { source: Track.Source.Camera });
  } else {
    choices.videoTrack?.stop();
    if (choices.videoEnabled) {
      await local.setCameraEnabled(true, choices.videoDeviceId ? { deviceId: choices.videoDeviceId } : undefined);
    }
  }

  if (choices.speakerDeviceId && choices.speakerDeviceId !== "default") {
    await room.switchActiveDevice("audiooutput", choices.speakerDeviceId).catch(() => false);
  }
}
