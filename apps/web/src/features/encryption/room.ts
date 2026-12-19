import { ExternalE2EEKeyProvider, isE2EESupported, Room, type RoomOptions } from "livekit-client";
import E2EEWorker from "livekit-client/e2ee-worker?worker";

export const encryptionSupported = (): boolean => isE2EESupported();

/** A room whose media and data are encrypted in this browser. Each room needs its own worker. */
export function createRoom(options: RoomOptions, key: string | null): { room: Room; ready: () => Promise<void> } {
  if (!key) {
    return { room: new Room(options), ready: async () => {} };
  }
  const keyProvider = new ExternalE2EEKeyProvider();
  const room = new Room({ ...options, encryption: { keyProvider, worker: new E2EEWorker() } });
  return {
    room,
    /** Call before connecting. */
    ready: async () => {
      await keyProvider.setKey(key);
      await room.setE2EEEnabled(true);
    },
  };
}
