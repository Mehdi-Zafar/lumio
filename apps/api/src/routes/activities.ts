import {
  AgendaControl,
  AgendaItemInput,
  AppError,
  AskQuestionInput,
  CreatePollInput,
  isHostRole,
  MeetingCode,
  VoteInput,
  type Activities,
  type ActivityNotice,
} from "@lumio/shared";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { parse } from "../http";
import type { InCall } from "../services/in-call";

type CodeParams = { Params: { code: string } };
type ItemParams = { Params: { code: string; id: string } };

/** Polls, questions and the agenda of the meeting you are in. */
export function activityRoutes(inCall: InCall): FastifyPluginAsync {
  return async (app) => {
    const { activities, outcomes, sessions, livekit } = app.deps;
    const limited = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };

    /** The caller, checked to be in the meeting now, and the session their actions belong to. */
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

    const changed = (meetingId: string, what: Extract<ActivityNotice, { kind: "changed" }>["what"]) =>
      livekit.notify(meetingId, { kind: "changed", what });

    app.get<CodeParams>("/meetings/:code/activities", async (request): Promise<Activities> => {
      const { viewer, role, session } = await context(request);
      const [polls, questions, agenda, saved, suggestions, moments, joinedAt] = await Promise.all([
        activities.polls(session.id, viewer.id, isHostRole(role)),
        activities.questions(session.id, viewer.id),
        activities.agenda(session.id),
        outcomes.list(session.id),
        outcomes.suggestions(session.id),
        outcomes.moments(session.id, viewer.id),
        sessions.joinedAt(session.id, viewer.id),
      ]);
      const now = new Date();
      return {
        sessionId: session.id,
        serverTime: now.toISOString(),
        startedAt: session.startedAt.toISOString(),
        // The webhook that records the join can be a moment behind the first request.
        joinedAt: (joinedAt ?? now).toISOString(),
        polls,
        questions,
        agenda,
        outcomes: saved,
        suggestions,
        moments,
      };
    });

    // ----- Polls --------------------------------------------------------------------------------------

    app.post<CodeParams>("/meetings/:code/polls", limited, async (request, reply) => {
      const { viewer, row, session, displayName } = await hostContext(request);
      const input = parse(CreatePollInput, request.body);
      await activities.createPoll(session.id, { id: viewer.id, name: displayName }, input);
      await changed(row.id, "polls");
      await livekit.notify(row.id, { kind: "poll-opened", question: input.question });
      return reply.code(201).send({ ok: true });
    });

    app.post<ItemParams>("/meetings/:code/polls/:id/vote", limited, async (request) => {
      const { viewer, row, session } = await context(request);
      const { optionIds } = parse(VoteInput, request.body);
      await activities.vote(session.id, request.params.id, viewer.id, optionIds);
      await changed(row.id, "polls");
      return { ok: true };
    });

    app.post<ItemParams>("/meetings/:code/polls/:id/close", limited, async (request) => {
      const { row, session } = await hostContext(request);
      await activities.closePoll(session.id, request.params.id);
      await changed(row.id, "polls");
      return { ok: true };
    });

    // ----- Questions ----------------------------------------------------------------------------------

    app.post<CodeParams>("/meetings/:code/questions", limited, async (request, reply) => {
      const { viewer, row, session, displayName } = await context(request);
      const { text } = parse(AskQuestionInput, request.body);
      await activities.ask(session.id, { id: viewer.id, name: displayName }, text);
      await changed(row.id, "questions");
      return reply.code(201).send({ ok: true });
    });

    app.post<ItemParams>("/meetings/:code/questions/:id/vote", limited, async (request) => {
      const { viewer, row, session } = await context(request);
      await activities.toggleVote(session.id, request.params.id, viewer.id);
      await changed(row.id, "questions");
      return { ok: true };
    });

    app.post<ItemParams>("/meetings/:code/questions/:id/answered", limited, async (request) => {
      const { row, session } = await hostContext(request);
      const { answered } = parse(z.object({ answered: z.boolean() }), request.body);
      await activities.setAnswered(session.id, request.params.id, answered);
      await changed(row.id, "questions");
      return { ok: true };
    });

    app.delete<ItemParams>("/meetings/:code/questions/:id", limited, async (request) => {
      const { viewer, role, row, session } = await context(request);
      await activities.removeQuestion(session.id, request.params.id, viewer, isHostRole(role));
      await changed(row.id, "questions");
      return { ok: true };
    });

    // ----- Agenda -------------------------------------------------------------------------------------

    app.post<CodeParams>("/meetings/:code/agenda", limited, async (request, reply) => {
      const { row, session } = await hostContext(request);
      await activities.addItem(session.id, parse(AgendaItemInput, request.body));
      await changed(row.id, "agenda");
      return reply.code(201).send({ ok: true });
    });

    app.delete<ItemParams>("/meetings/:code/agenda/:id", limited, async (request) => {
      const { row, session } = await hostContext(request);
      await activities.removeItem(session.id, request.params.id);
      await changed(row.id, "agenda");
      return { ok: true };
    });

    app.post<CodeParams>("/meetings/:code/agenda/control", limited, async (request) => {
      const { row, session } = await hostContext(request);
      const control = parse(AgendaControl, request.body);
      if (control.action === "start") {
        await activities.startItem(session.id, control.itemId);
      } else {
        await activities.stopAgenda(session.id);
      }
      await changed(row.id, "agenda");
      return { ok: true };
    });
  };
}
