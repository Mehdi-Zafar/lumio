import type { FastifyPluginAsync } from "fastify";
import { isPerson, type LiveKit } from "../livekit";
import type { Moderation } from "../services/moderation";
import { findMeetingById, markParticipantLeft, markRoomFinished, markRoomStarted } from "../services/meetings";
import { parseSideRoomName } from "../services/side-rooms";

/** Receives signed LiveKit webhooks (room and participant lifecycle) and keeps meeting history current. */
export function livekitWebhookRoutes(livekit: LiveKit, moderation: Moderation): FastifyPluginAsync {
  return async (app) => {
    const { db, calls, presence, sessions, recordings, transcription, sideRooms, activities } = app.deps;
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
      // Recorder events name no room at the top level.
      if (event.egressInfo) {
        await recordings.handleEgress(event.egressInfo);
        request.log.info({ event: event.event, room: event.egressInfo.roomName }, "livekit webhook");
        return reply.code(200).send({ ok: true });
      }
      const roomName = event.room?.name;
      if (!roomName) {
        return reply.code(200).send({ ok: true });
      }
      const roomSid = event.room?.sid;
      // Recorders and agents come and go without being attendees or counting as the call being answered.
      const person = event.participant && isPerson(event.participant) ? event.participant : null;
      // Breakout rooms and huddles belong to a meeting but are not meetings, so they keep no history.
      const side = parseSideRoomName(roomName);
      if (side) {
        if ((event.event === "participant_left" || event.event === "participant_joined") && person?.identity) {
          const row = await findMeetingById(db, side.meetingId);
          if (row && event.event === "participant_left") {
            await sideRooms.disconnected(row, person.identity, side.ref);
          } else if (row) {
            await sideRooms.arrived(row, person.identity, side.ref);
          }
        }
        return reply.code(200).send({ ok: true });
      }
      switch (event.event) {
        case "room_started":
          await markRoomStarted(db, roomName);
          if (roomSid) {
            await sessions.ensure(roomName, roomSid);
          }
          break;
        case "room_finished":
          await transcription.roomFinishing(roomName);
          await markRoomFinished(db, roomName);
          if (roomSid) {
            for (const sessionId of await sessions.close(roomSid)) {
              await activities.stopAgenda(sessionId);
            }
          }
          await sideRooms.closeAll(roomName);
          await calls.roomFinished(roomName);
          break;
        case "participant_joined":
          if (person?.identity) {
            const row = await findMeetingById(db, roomName);
            if (row && !(await moderation.arrived(row, person.identity))) {
              request.log.info({ room: roomName }, "turned away someone who was removed");
              break;
            }
            const session = roomSid ? await sessions.ensure(roomName, roomSid) : null;
            if (session) {
              await sessions.attendeeJoined(session.id, person.identity, person.name || person.identity);
            }
            await calls.participantJoined(roomName, person.identity);
          }
          break;
        case "participant_left":
          if (person?.identity) {
            const session = roomSid ? await sessions.ensure(roomName, roomSid) : null;
            if (session) {
              await sessions.attendeeLeft(session.id, person.identity);
            }
            const connectedAt = new Date(Number(person.joinedAtMs));
            await markParticipantLeft(db, roomName, person.identity, connectedAt);
            await presence.changed(person.identity);
            const row = await findMeetingById(db, roomName);
            if (row) {
              // Leaving the meeting leaves its side rooms, unless they have already come back.
              if (!(await livekit.findParticipant(row.id, person.identity))) {
                await sideRooms.expel(row.id, person.identity);
              }
              const promoted = await moderation.handleDeparture(row, person.identity);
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
