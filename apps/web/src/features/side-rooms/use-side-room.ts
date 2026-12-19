import type { SideRoomJoin, SideRoomRef } from "@lumio/shared";
import { ParticipantEvent, RoomEvent, type Room } from "livekit-client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { SOURCE, sourceAllowed } from "@/features/call/call-context";
import { markSelfMute } from "@/features/call/use-call-health";
import { roomOptions } from "@/features/call/use-call-room";
import { createRoom } from "@/features/encryption/room";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";

export type SideRoomSession = { ref: SideRoomRef; room: Room };

export type SideRoomControls = {
  /** The breakout room or huddle this person is in, once connected. */
  active: SideRoomSession | null;
  busy: boolean;
  join: (ref: SideRoomRef) => Promise<void>;
  leave: () => Promise<void>;
};

export const SideRoomContext = createContext<SideRoomControls | null>(null);

export function useSideRooms(): SideRoomControls {
  const controls = useContext(SideRoomContext);
  if (!controls) {
    throw new Error("useSideRooms must be used inside a call");
  }
  return controls;
}

type Media = { mic: boolean; camera: boolean };

/** The server restores publishing rights just after we ask to come back; wait for that before publishing. */
function waitUntilAllowed(room: Room, source: number): Promise<void> {
  const local = room.localParticipant;
  const allowed = () => local.permissions?.canPublish !== false && sourceAllowed(local.permissions?.canPublishSources, source);
  if (allowed()) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      local.off(ParticipantEvent.ParticipantPermissionsChanged, check);
      resolve();
    };
    const check = () => {
      if (allowed()) {
        done();
      }
    };
    const timer = window.setTimeout(done, 4000);
    local.on(ParticipantEvent.ParticipantPermissionsChanged, check);
  });
}

async function publish(room: Room, media: Partial<Media>): Promise<void> {
  if (media.mic) {
    await waitUntilAllowed(room, SOURCE.microphone);
    await room.localParticipant.setMicrophoneEnabled(true).catch(() => undefined);
  }
  if (media.camera) {
    await waitUntilAllowed(room, SOURCE.camera);
    await room.localParticipant.setCameraEnabled(true).catch(() => undefined);
  }
}

/**
 * Moves this person's microphone (and, for breakout rooms, camera) into a second media room and back, while
 * they stay connected to the meeting. The server separately stops them sending that media to the meeting.
 */
export function useSideRoom(main: Room, code: string, encryptionKey: string | null): SideRoomControls {
  const [active, setActive] = useState<SideRoomSession | null>(null);
  const [busy, setBusy] = useState(false);
  const current = useRef<(SideRoomSession & { onLost: () => void; entered: Media }) | null>(null);
  const working = useRef(false);

  /** Disconnects the side room, returning what was switched on in it. */
  const detach = useCallback(async (): Promise<(Media & { kind: SideRoomRef["kind"] }) | null> => {
    const side = current.current;
    if (!side) {
      return null;
    }
    current.current = null;
    side.room.off(RoomEvent.Disconnected, side.onLost);
    const local = side.room.localParticipant;
    const connected = side.room.state !== "disconnected";
    const media = connected ? { mic: local.isMicrophoneEnabled, camera: local.isCameraEnabled } : side.entered;
    await side.room.disconnect();
    setActive(null);
    return { ...media, kind: side.ref.kind };
  }, []);

  /** Tells the server we are back and switches on again, in the meeting, what was on in the side room. */
  const returnToMain = useCallback(
    async (media: Media & { kind: SideRoomRef["kind"] }) => {
      await api(`/meetings/${code}/side-room`, { method: "DELETE" }).catch(() => undefined);
      // The camera never left the meeting during a huddle.
      await publish(main, { mic: media.mic, camera: media.kind === "breakout" && media.camera });
    },
    [code, main],
  );

  const leave = useCallback(async () => {
    if (working.current) {
      return;
    }
    working.current = true;
    setBusy(true);
    try {
      const media = await detach();
      if (media) {
        await returnToMain(media);
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  }, [detach, returnToMain]);

  const join = useCallback(
    async (ref: SideRoomRef) => {
      if (working.current || (current.current?.ref.id === ref.id && current.current.ref.kind === ref.kind)) {
        return;
      }
      working.current = true;
      setBusy(true);
      const local = main.localParticipant;
      const before = await detach();
      const media: Media = {
        mic: before ? before.mic : local.isMicrophoneEnabled,
        camera: before?.kind === "breakout" ? before.camera : local.isCameraEnabled,
      };
      try {
        markSelfMute();
        await local.setMicrophoneEnabled(false);
        if (ref.kind === "breakout") {
          await local.setScreenShareEnabled(false);
          await local.setCameraEnabled(false);
        }
        const { token, serverUrl } = await api<SideRoomJoin>(`/meetings/${code}/side-room`, { method: "POST", body: ref });
        // A side room of an encrypted meeting is encrypted with the same key.
        const { room, ready } = createRoom(roomOptions, encryptionKey);
        await ready();
        await room.connect(serverUrl, token);
        const onLost = () => void leave();
        room.on(RoomEvent.Disconnected, onLost);
        current.current = { ref, room, onLost, entered: media };
        setActive({ ref, room });
        await publish(room, { mic: media.mic, camera: ref.kind === "breakout" && media.camera });
        if (ref.kind === "huddle") {
          await publish(main, { camera: media.camera && !local.isCameraEnabled });
        }
      } catch (error) {
        toast(error instanceof ApiError ? error.message : "Could not move you to that room.", "warning");
        await returnToMain({ ...media, kind: "breakout" });
      } finally {
        working.current = false;
        setBusy(false);
      }
    },
    [main, code, encryptionKey, detach, leave, returnToMain],
  );

  // Leaving the meeting leaves the side room with it; the server tidies up on its own.
  useEffect(
    () => () => {
      const side = current.current;
      if (side) {
        current.current = null;
        side.room.off(RoomEvent.Disconnected, side.onLost);
        void side.room.disconnect();
      }
    },
    [],
  );

  return { active, busy, join, leave };
}
