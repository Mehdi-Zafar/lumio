import {
  AppError,
  AssignBreakoutInput,
  HuddleInput,
  isHostRole,
  MeetingCode,
  OpenBreakoutsInput,
  SideRoomRef,
} from "@lumio/shared";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { parse } from "../http";
import type { InCall } from "../services/in-call";

type CodeParams = { Params: { code: string } };
type HuddleParams = { Params: { code: string; huddleId: string } };

/** Breakout rooms and side huddles. */
export function sideRoomRoutes(inCall: InCall): FastifyPluginAsync {
  return async (app) => {
    const { sideRooms } = app.deps;
    const limited = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };

    async function context(request: FastifyRequest<CodeParams>) {
      return inCall.require(request, parse(MeetingCode, request.params.code));
    }

    async function hostContext(request: FastifyRequest<CodeParams>) {
      const found = await context(request);
      if (!isHostRole(found.role)) {
        throw new AppError("forbidden", "Only the host and co-hosts can do that.");
      }
      return found;
    }

    app.post<CodeParams>("/meetings/:code/breakouts", limited, async (request, reply) => {
      const { row } = await hostContext(request);
      return reply.code(201).send(await sideRooms.openBreakouts(row, parse(OpenBreakoutsInput, request.body)));
    });

    app.patch<CodeParams>("/meetings/:code/breakouts", async (request) => {
      const { row } = await hostContext(request);
      const { userId, roomId } = parse(AssignBreakoutInput, request.body);
      await sideRooms.assign(row, userId, roomId);
      return { ok: true };
    });

    app.delete<CodeParams>("/meetings/:code/breakouts", async (request) => {
      const { row } = await hostContext(request);
      await sideRooms.closeBreakouts(row);
      return { ok: true };
    });

    app.post<CodeParams>("/meetings/:code/huddles", limited, async (request, reply) => {
      const { viewer, row, displayName } = await context(request);
      const { identity, huddleId } = parse(HuddleInput, request.body);
      const id = await sideRooms.huddle(row, { userId: viewer.id, name: displayName }, identity, huddleId);
      return reply.code(201).send({ huddleId: id });
    });

    app.post<HuddleParams>("/meetings/:code/huddles/:huddleId/decline", limited, async (request) => {
      const { viewer, row, displayName } = await context(request);
      const ref = parse(SideRoomRef, { kind: "huddle", id: request.params.huddleId });
      await sideRooms.decline(row, ref.id, { userId: viewer.id, name: displayName });
      return { ok: true };
    });

    /** Step into a side room. Staying connected to the main room is expected. */
    app.post<CodeParams>("/meetings/:code/side-room", limited, async (request) => {
      const { viewer, row, role } = await context(request);
      return sideRooms.enter(row, viewer.id, role, parse(SideRoomRef, request.body));
    });

    app.delete<CodeParams>("/meetings/:code/side-room", async (request) => {
      const { viewer, row } = await context(request);
      await sideRooms.leave(row, viewer.id);
      return { ok: true };
    });
  };
}
