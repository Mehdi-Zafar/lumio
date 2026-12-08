import { parseParticipantMetadata, type ParticipantMetadata } from "@lumio/shared";
import {
  AccessToken,
  RoomServiceClient,
  WebhookReceiver,
  type ParticipantInfo,
  type ParticipantPermission,
  type TrackSource,
  type VideoGrant,
} from "livekit-server-sdk";
import type { Config } from "./config";

export type LiveKit = ReturnType<typeof createLiveKit>;

/**
 * Least-privilege grant for a browser token. Host powers (mute others, remove, admit) go through API routes
 * that check the role; the token never carries room-admin rights, and clients cannot edit their own metadata.
 */
export function grantFor(room: string, sources: TrackSource[]): VideoGrant {
  return {
    room,
    roomJoin: true,
    canSubscribe: true,
    canPublish: true,
    canPublishSources: sources,
    canPublishData: true,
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
    sources: TrackSource[];
  }): Promise<string> {
    const token = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, {
      identity: input.identity,
      name: input.name,
      metadata: JSON.stringify(input.metadata),
      ttl: config.LIVEKIT_TOKEN_TTL,
    });
    token.addGrant(grantFor(input.room, input.sources));
    return token.toJwt();
  }

  /** Participants connected to a room; empty when the room does not exist yet. */
  async function participants(room: string): Promise<ParticipantInfo[]> {
    try {
      return await rooms.listParticipants(room);
    } catch {
      return [];
    }
  }

  async function presentNames(room: string): Promise<string[]> {
    const list = await participants(room);
    return list.map((participant) => participant.name || participant.identity);
  }

  async function findParticipant(room: string, identity: string): Promise<ParticipantInfo | null> {
    try {
      return await rooms.getParticipant(room, identity);
    } catch {
      return null;
    }
  }

  async function updateParticipant(
    room: string,
    identity: string,
    update: { metadata?: ParticipantMetadata; permission?: Partial<ParticipantPermission>; attributes?: Record<string, string> },
  ): Promise<void> {
    await rooms.updateParticipant(room, identity, {
      ...(update.metadata ? { metadata: JSON.stringify(update.metadata) } : {}),
      ...(update.permission ? { permission: update.permission } : {}),
      ...(update.attributes ? { attributes: update.attributes } : {}),
    });
  }

  return {
    rooms,
    webhooks,
    mintToken,
    participants,
    presentNames,
    findParticipant,
    updateParticipant,
    metadataOf: (info: ParticipantInfo) => parseParticipantMetadata(info.metadata),
    publicUrl: config.LIVEKIT_PUBLIC_URL,
  };
}
