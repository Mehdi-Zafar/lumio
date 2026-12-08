import type { FastifyPluginAsync } from "fastify";
import type { LiveKit } from "../livekit";
import type { Moderation } from "../services/moderation";
import { findMeetingById, markParticipantLeft, markRoomFinished, markRoomStarted } from "../services/meetings";

/** Receives signed LiveKit webhooks (room and participant lifecycle) and keeps meeting history current. */
export function livekitWebhookRoutes(livekit: LiveKit, moderation: Moderation): FastifyPluginAsync {
  return async (app) => {
    const { db, calls, presence } = app.deps;
    app.addContentTypeParser("application/webhook+json", { parseAs: "string" }, (_request, body, done) =>
      done(null, body),
    );

    app.post("/livekit/webhook", { config: { rateLimit: false } }, async (request, reply) => {
      let event;
      try {
        event = await livekit.webhooks.receive(String(request.body ?? ""), request.headers.authorization);
      } catch {
        return reply.code(401).send({ error: { code: "unauthorized", message: "Invalid webhook signature." } });
      }
      const roomName = event.room?.name;
      if (!roomName) {
        return reply.code(200).send({ ok: true });
      }
      switch (event.event) {
        case "room_started":
          await markRoomStarted(db, roomName);
          break;
        case "room_finished":
          await markRoomFinished(db, roomName);
          await calls.roomFinished(roomName);
          break;
        case "participant_joined":
          if (event.participant?.identity) {
            await calls.participantJoined(roomName, event.participant.identity);
          }
          break;
        case "participant_left":
          if (event.participant?.identity) {
            const connectedAt = new Date(Number(event.participant.joinedAtMs));
            await markParticipantLeft(db, roomName, event.participant.identity, connectedAt);
            await presence.changed(event.participant.identity);
            const row = await findMeetingById(db, roomName);
            if (row) {
              const promoted = await moderation.handleDeparture(row, event.participant.identity);
              if (promoted) {
                request.log.info({ room: roomName }, "promoted a co-host after the hosts left");
              }
            }
          }
          break;
        default:
          break;
      }
      request.log.info({ event: event.event, room: roomName }, "livekit webhook");
      return reply.code(200).send({ ok: true });
    });
  };
}
