import type { ParticipantMetadata, ParticipantRole } from "@lumio/shared";
import { AccessToken, RoomServiceClient, WebhookReceiver, type VideoGrant } from "livekit-server-sdk";
import type { Config } from "./config";

export type LiveKit = ReturnType<typeof createLiveKit>;

/** Grants per role. Least privilege: guests and participants cannot administer the room. */
export function grantsFor(_role: ParticipantRole, room: string): VideoGrant {
  // Host powers (mute others, remove, admit) are exercised through API routes that check the role,
  // never through room-admin grants in a browser token.
  return {
    room,
    roomJoin: true,
    canSubscribe: true,
    canPublish: true,
    canPublishData: true,
    // Names and metadata are owned by the server, so a client cannot promote itself.
    canUpdateOwnMetadata: false,
    roomAdmin: false,
    roomRecord: false,
    hidden: false,
  };
}

export function createLiveKit(config: Config) {
  const rooms = new RoomServiceClient(config.LIVEKIT_URL, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const webhooks = new WebhookReceiver(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);

  async function mintToken(input: {
    room: string;
    identity: string;
    name: string;
    metadata: ParticipantMetadata;
  }): Promise<string> {
    const token = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, {
      identity: input.identity,
      name: input.name,
      metadata: JSON.stringify(input.metadata),
      ttl: config.LIVEKIT_TOKEN_TTL,
    });
    token.addGrant(grantsFor(input.metadata.role, input.room));
    return token.toJwt();
  }

  /** Names of participants currently connected to a room; empty when the room does not exist yet. */
  async function presentNames(room: string): Promise<string[]> {
    try {
      const participants = await rooms.listParticipants(room);
      return participants.map((participant) => participant.name || participant.identity);
    } catch {
      return [];
    }
  }

  return { rooms, webhooks, mintToken, presentNames, publicUrl: config.LIVEKIT_PUBLIC_URL };
}
