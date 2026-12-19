import { AppError, CatchUpInput, isHostRole, MeetingCode, OutcomeInput, type ActivityNotice, type CatchUp } from "@lumio/shared";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { parse, requireAccount } from "../http";
import type { InCall } from "../services/in-call";
import { findMeetingByCode, roleFor } from "../services/meetings";

type CodeParams = { Params: { code: string } };
type ItemParams = { Params: { code: string; id: string } };

/** Decisions, tasks, moments and the assistant, for the meeting you are in. */
export function outcomeRoutes(inCall: InCall): FastifyPluginAsync {
  return async (app) => {
    const { db, outcomes, assistant, livekit } = app.deps;
    const limited = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };

    /** The caller, checked to be in the meeting now, and the session their actions belong to. */
    async function context(request: FastifyRequest<CodeParams>) {
      return inCall.require(request, parse(MeetingCode, request.params.code));
    }

    const changed = (meetingId: string, what: Extract<ActivityNotice, { kind: "changed" }>["what"]) =>
      livekit.notify(meetingId, { kind: "changed", what });

    // ----- The assistant ------------------------------------------------------------------------------

    app.post<CodeParams>("/meetings/:code/assistant", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request) => {
      const viewer = requireAccount(request);
      const row = await findMeetingByCode(db, parse(MeetingCode, request.params.code));
      if (!isHostRole(await roleFor(db, row, viewer))) {
        throw new AppError("forbidden", "Only the host and co-hosts can do that.");
      }
      const { enabled } = parse(z.object({ enabled: z.boolean() }), request.body);
      await assistant.setEnabled(row, enabled);
      return { ok: true };
    });

    app.post<CodeParams>("/meetings/:code/catch-up", { config: { rateLimit: { max: 6, timeWindow: "1 minute" } } }, async (request): Promise<CatchUp> => {
      const { viewer, row, session } = await context(request);
      const { range } = parse(CatchUpInput, request.body);
      return assistant.catchUp(row, session, viewer.id, range);
    });

    // ----- Decisions and tasks ------------------------------------------------------------------------

    app.post<CodeParams>("/meetings/:code/outcomes", limited, async (request, reply) => {
      const { viewer, row, session, displayName } = await context(request);
      const input = parse(OutcomeInput, request.body);
      await outcomes.add(session.id, input, { id: viewer.id, name: displayName }, { at: new Date(), suggested: false });
      await changed(row.id, "outcomes");
      return reply.code(201).send({ ok: true });
    });

    app.patch<ItemParams>("/meetings/:code/outcomes/:id", limited, async (request) => {
      const { viewer, role, row, session } = await context(request);
      await outcomes.update(session.id, request.params.id, parse(OutcomeInput, request.body), viewer, isHostRole(role));
      await changed(row.id, "outcomes");
      return { ok: true };
    });

    app.delete<ItemParams>("/meetings/:code/outcomes/:id", limited, async (request) => {
      const { viewer, role, row, session } = await context(request);
      await outcomes.remove(session.id, request.params.id, viewer, isHostRole(role));
      await changed(row.id, "outcomes");
      return { ok: true };
    });

    app.post<ItemParams>("/meetings/:code/suggestions/:id/confirm", limited, async (request) => {
      const { viewer, row, session, displayName } = await context(request);
      await outcomes.confirm(session.id, request.params.id, parse(OutcomeInput, request.body), { id: viewer.id, name: displayName });
      await changed(row.id, "outcomes");
      return { ok: true };
    });

    app.delete<ItemParams>("/meetings/:code/suggestions/:id", limited, async (request) => {
      const { row, session } = await context(request);
      await outcomes.dismiss(session.id, request.params.id);
      await changed(row.id, "outcomes");
      return { ok: true };
    });

    // ----- Moments ------------------------------------------------------------------------------------

    app.post<CodeParams>("/meetings/:code/moments", limited, async (request, reply) => {
      const { viewer, row, session, displayName } = await context(request);
      await outcomes.saveMoment(session, { id: viewer.id, name: displayName });
      await changed(row.id, "moments");
      return reply.code(201).send({ ok: true });
    });

    app.delete<ItemParams>("/meetings/:code/moments/:id", limited, async (request) => {
      const { viewer, role, row, session } = await context(request);
      await outcomes.removeMoment(session.id, request.params.id, viewer, isHostRole(role));
      await changed(row.id, "moments");
      return { ok: true };
    });
  };
}
