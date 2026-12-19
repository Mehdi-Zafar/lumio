import { RoomEvent, type Room } from "livekit-client";
import { useEffect, useState } from "react";

/** True once something in the call could not be decrypted, which means two people hold different keys. */
export function useEncryptionErrors(room: Room): boolean {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const onError = () => setFailed(true);
    room.on(RoomEvent.EncryptionError, onError);
    return () => {
      room.off(RoomEvent.EncryptionError, onError);
    };
  }, [room]);
  return failed;
}
