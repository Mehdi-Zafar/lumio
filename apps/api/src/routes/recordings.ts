import { AppError, isHostRole, MeetingCode, TranscriptUpload, type Recap, type SessionRef } from "@lumio/shared";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { parse, requireAccount } from "../http";
import { findMeetingByCode, roleFor } from "../services/meetings";
import { sessionRef } from "../services/sessions";

type CodeParams = { Params: { code: string } };
type IdParams = { Params: { id: string } };

/** Allows for jitter between the first join and the first chat message of a run. */
const CHAT_LEAD_MS = 60_000;

/** Recording, transcription and the meeting page. Every file and page request is authorized here. */
export const recordingRoutes: FastifyPluginAsync = async (app) => {
  const { db, sessions, recordings, transcription, chat, livekit, activities, collab, outcomes, assistant } = app.deps;

  /** The meeting behind a code, if the signed-in viewer hosts or co-hosts it. */
  async function requireHosted(request: FastifyRequest<CodeParams>) {
    const viewer = requireAccount(request);
    const row = await findMeetingByCode(db, parse(MeetingCode, request.params.code));
    if (!isHostRole(await roleFor(db, row, viewer))) {
      throw new AppError("forbidden", "Only the host and co-hosts can do that.");
    }
    return { viewer, row };
  }

  const limited = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  app.post<CodeParams>("/meetings/:code/recording", limited, async (request, reply) => {
    const { viewer, row } = await requireHosted(request);
    return reply.code(201).send({ recording: await recordings.start(row, viewer) });
  });

  app.delete<CodeParams>("/meetings/:code/recording", async (request) => {
    const { row } = await requireHosted(request);
    await recordings.stop(row);
    return { ok: true };
  });

  app.post<CodeParams>("/meetings/:code/transcription", limited, async (request) => {
    const { row } = await requireHosted(request);
    const { enabled } = parse(z.object({ enabled: z.boolean() }), request.body);
    await transcription.setEnabled(row, enabled);
    return { ok: true };
  });

  app.get<CodeParams>("/meetings/:code/sessions", async (request): Promise<{ sessions: SessionRef[] }> => {
    const viewer = requireAccount(request);
    const row = await findMeetingByCode(db, parse(MeetingCode, request.params.code));
    return { sessions: await sessions.accessible(row.id, viewer) };
  });

  app.get<IdParams>("/sessions/:id", async (request): Promise<Recap> => {
    const viewer = requireAccount(request);
    const { session, meeting, isHost } = await sessions.require(request.params.id, viewer);
    const nextStart = await sessions.nextStart(session);
    const chatFrom = new Date(session.startedAt.getTime() - CHAT_LEAD_MS);
    const chatTo = nextStart ? new Date(nextStart.getTime() - CHAT_LEAD_MS) : null;
    // While the meeting runs, poll results stay hidden from people who have not voted.
    const seesResults = isHost || session.endedAt !== null;
    const [attendees, recorded, transcript, messages, all, agenda, polls, questions, hasDocument, saved, moments, summary] = await Promise.all([
      sessions.attendees(session.id),
      recordings.forSession(session.id),
      transcription.forSession(session.id),
      chat.meetingMessages(meeting.id, viewer, chatFrom, chatTo),
      sessions.accessible(meeting.id, viewer),
      activities.agenda(session.id),
      activities.polls(session.id, viewer.id, seesResults),
      activities.questions(session.id, viewer.id),
      collab.exists(session.id),
      outcomes.list(session.id),
      outcomes.moments(session.id, viewer.id),
      assistant.summaryOf(session.id),
    ]);
    return {
      session: sessionRef(session),
      meeting: { code: meeting.code, title: meeting.title },
      isHost,
      attendees,
      recordings: recorded,
      transcript,
      chat: messages,
      agenda,
      polls,
      questions,
      assistant: session.assistant,
      canSummarize: session.assistant && assistant.available && session.endedAt !== null,
      summary,
      outcomes: saved,
      moments,
      hasDocument,
      otherSessions: all.filter((other) => other.id !== session.id),
    };
  });

  /** The session's shared notes and whiteboard, as a Yjs update the meeting page applies and reads. */
  app.get<IdParams>("/sessions/:id/document", async (request) => {
    const viewer = requireAccount(request);
    const { session } = await sessions.require(request.params.id, viewer);
    const state = await collab.snapshot(session.id);
    return { state: state ? Buffer.from(state).toString("base64") : null };
  });

  app.delete<IdParams>("/sessions/:id/transcript", async (request) => {
    const viewer = requireAccount(request);
    const { session, isHost } = await sessions.require(request.params.id, viewer);
    if (!isHost) {
      throw new AppError("forbidden", "Only the host can delete a transcript.");
    }
    await transcription.removeForSession(session.id);
    // A summary is made from the transcript, so it goes with it. Decisions people confirmed stay.
    await assistant.removeSummary(session.id);
    return { ok: true };
  });

  app.post<IdParams>("/sessions/:id/summary", limited, async (request, reply) => {
    const viewer = requireAccount(request);
    const { session, isHost } = await sessions.require(request.params.id, viewer);
    if (!isHost) {
      throw new AppError("forbidden", "Only the host can have the summary written.");
    }
    await assistant.summarize(session.id);
    return reply.code(202).send({ ok: true });
  });

  app.get<IdParams & { Querystring: { download?: string } }>("/recordings/:id/media", async (request, reply) => {
    const viewer = requireAccount(request);
    const url = await recordings.playbackUrl(request.params.id, viewer, request.query.download === "1");
    return reply.header("cache-control", "private, no-store").redirect(url, 302);
  });

  app.delete<IdParams>("/recordings/:id", async (request) => {
    const viewer = requireAccount(request);
    await recordings.remove(request.params.id, viewer);
    return { ok: true };
  });

  /** Called by the transcription agent with a server-signed agent token, not by browsers. */
  app.post<IdParams>("/internal/meetings/:id/transcript", { config: { rateLimit: false } }, async (request) => {
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1];
    if (!token || !(await livekit.isAgentToken(token, request.params.id))) {
      throw new AppError("unauthorized", "Not allowed.");
    }
    const upload = parse(TranscriptUpload, request.body);
    const stored = await transcription.ingest(request.params.id, upload);
    if (stored > 0) {
      await assistant.linesArrived(request.params.id, upload.roomSid);
    }
    return { stored };
  });
};
