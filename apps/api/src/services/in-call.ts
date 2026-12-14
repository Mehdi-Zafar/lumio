import type { Database } from "@lumio/db";
import { AppError, type ParticipantRole } from "@lumio/shared";
import type { FastifyRequest } from "fastify";
import { requireUser, type SessionUser } from "../http";
import type { LiveKit } from "../livekit";
import { findMeetingByCode, roleFor, type MeetingRow } from "./meetings";
import type { SessionRow, Sessions } from "./sessions";

/**
 * "Are you in this meeting right now?" The media server is the authority, so being removed or having left
 * takes effect immediately.
 */
export function createInCall(db: Database, livekit: LiveKit, sessions: Sessions) {
  async function require(
    request: FastifyRequest,
    code: string,
  ): Promise<{ viewer: SessionUser; row: MeetingRow; role: ParticipantRole; displayName: string; session: SessionRow }> {
    const viewer = requireUser(request);
    const row = await findMeetingByCode(db, code);
    const participant = await livekit.findParticipant(row.id, viewer.id);
    if (!participant) {
      throw new AppError("forbidden", "Join the meeting first.");
    }
    const sid = await livekit.roomSid(row.id);
    const session = sid ? await sessions.ensure(row.id, sid) : null;
    if (!session) {
      throw new AppError("conflict", "The meeting is not running.");
    }
    return { viewer, row, role: await roleFor(db, row, viewer), displayName: participant.name || viewer.name, session };
  }

  return { require };
}

export type InCall = ReturnType<typeof createInCall>;
