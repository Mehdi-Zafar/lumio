import { DATA_TOPICS, parseParticipantMetadata, type ActivityNotice, type ParticipantMetadata } from "@lumio/shared";
import {
  AccessToken,
  AgentDispatchClient,
  DataPacket_Kind,
  EgressClient,
  RoomServiceClient,
  TokenVerifier,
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

// Values of LiveKit's ParticipantInfo.Kind: people are STANDARD or SIP; recorders and agents are not people.
const PERSON_KINDS = new Set([0, 3]);

export function isPerson(participant: { kind?: number }): boolean {
  return PERSON_KINDS.has(participant.kind ?? 0);
}

export function createLiveKit(config: Config) {
  const rooms = new RoomServiceClient(config.LIVEKIT_URL, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const webhooks = new WebhookReceiver(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const egress = new EgressClient(config.LIVEKIT_URL, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const dispatch = new AgentDispatchClient(config.LIVEKIT_URL, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const verifier = new TokenVerifier(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);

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

  /** People connected to a room (not recorders or agents); empty when the room does not exist yet. */
  async function participants(room: string): Promise<ParticipantInfo[]> {
    try {
      return (await rooms.listParticipants(room)).filter(isPerson);
    } catch {
      return [];
    }
  }

  /** LiveKit's id for the current run of a room, or null if it is not running. */
  async function roomSid(room: string): Promise<string | null> {
    const list = await rooms.listRooms([room]);
    return list[0]?.sid ?? null;
  }

  /** Publishes live meeting state (recording, transcription) to everyone in the room, if it is running. */
  async function setRoomMetadata(room: string, metadata: string): Promise<void> {
    try {
      await rooms.updateRoomMetadata(room, metadata);
    } catch {
      // No one is connected, so there is nobody to tell; the next join reads the meeting summary.
    }
  }

  /** Asks the named agent to join a room, replacing any earlier request for it. */
  async function dispatchAgent(room: string, agentName: string): Promise<void> {
    const existing = await dispatch.listDispatch(room).catch(() => []);
    await Promise.all(
      existing.filter((entry) => entry.agentName === agentName).map((entry) => dispatch.deleteDispatch(entry.id, room).catch(() => {})),
    );
    await dispatch.createDispatch(room, agentName);
  }

  /** True when people are connected and the named agent is neither in the room nor on its way. */
  async function agentMissing(room: string, agentName: string): Promise<boolean> {
    // Kind 4 is an agent participant.
    const connected = await rooms.listParticipants(room).catch(() => []);
    if (!connected.some(isPerson) || connected.some((participant) => participant.kind === 4)) {
      return false;
    }
    const dispatches = await dispatch.listDispatch(room);
    // Job status 0 is pending and 1 is running.
    return !dispatches.some(
      (entry) => entry.agentName === agentName && entry.state?.jobs.some((job) => (job.state?.status ?? 0) <= 1),
    );
  }

  /**
   * True if `token` is a server-issued agent token for `room`. Browser tokens are signed with the same key but
   * never carry the agent grant.
   */
  async function isAgentToken(token: string, room: string): Promise<boolean> {
    try {
      const claims = await verifier.verify(token);
      return claims.video?.agent === true && claims.video.room === room;
    } catch {
      return false;
    }
  }

  async function presentNames(room: string): Promise<string[]> {
    const list = await participants(room);
    return list.map((participant) => participant.name || participant.identity);
  }

  /** Tells people in a room that something changed; to `identities` only when given. */
  async function notify(room: string, notice: ActivityNotice, identities?: string[]): Promise<void> {
    try {
      await rooms.sendData(room, new TextEncoder().encode(JSON.stringify(notice)), DataPacket_Kind.RELIABLE, {
        topic: DATA_TOPICS.activity,
        ...(identities ? { destinationIdentities: identities } : {}),
      });
    } catch {
      // Nobody is connected; whoever joins next loads the current state.
    }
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
    egress,
    mintToken,
    participants,
    roomSid,
    setRoomMetadata,
    dispatchAgent,
    agentMissing,
    isAgentToken,
    presentNames,
    notify,
    findParticipant,
    updateParticipant,
    metadataOf: (info: ParticipantInfo) => parseParticipantMetadata(info.metadata),
    publicUrl: config.LIVEKIT_PUBLIC_URL,
  };
}
