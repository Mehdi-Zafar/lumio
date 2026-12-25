import {
  AppError,
  CreateMeetingInput,
  HandInput,
  HostAction,
  isHostRole,
  JoinInput,
  MeetingCode,
  MeetingSettings,
  publicSettings,
  UpdateMeetingSettingsInput,
  UpdateScheduleInput,
  type JoinResponse,
  type MeetingSummary,
  type WaitingResponse,
} from "@lumio/shared";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { networkOf, parse, requireAccount, requireUser, type SessionUser } from "../http";
import type { LiveKit } from "../livekit";
import type { Lobby } from "../services/lobby";
import { buildIcs } from "../services/ics";
import {
  cancelMeeting,
  createMeeting,
  ensurePersonalRoom,
  findMeetingByCode,
  hostNameOf,
  recordJoin,
  roleFor,
  saveSettings,
  scheduleOf,
  settingsOf,
  upcomingMeetings,
  updateSchedule,
  type MeetingRow,
} from "../services/meetings";
import type { Moderation } from "../services/moderation";
import { hashPasscode, verifyPasscode } from "../services/passcode";
import { allowedSources } from "../services/permissions";

const MAX_PASSCODE_ATTEMPTS = 5;
/** Wrong passcodes only: enough for a shared office, far too few to guess even a four-digit one. */
const MAX_PASSCODE_ATTEMPTS_PER_NETWORK = 20;

type CodeParams = { Params: { code: string } };
type TargetParams = { Params: { code: string; identity: string } };

export function meetingRoutes(livekit: LiveKit, lobby: Lobby, moderation: Moderation): FastifyPluginAsync {
  return async (app) => {
    const { db, config, chat, presence, sessions, roomState, sideRooms, hub } = app.deps;

    async function loadMeeting(request: FastifyRequest<CodeParams>): Promise<MeetingRow> {
      const code = parse(MeetingCode, request.params.code);
      return findMeetingByCode(db, code);
    }

    async function requireHost(row: MeetingRow, viewer: SessionUser) {
      const role = await roleFor(db, row, viewer);
      if (!isHostRole(role)) {
        throw new AppError("forbidden", "Only the host and co-hosts can do that.");
      }
      return role;
    }

    app.post("/meetings", async (request, reply) => {
      const viewer = requireAccount(request);
      const input = parse(CreateMeetingInput, request.body ?? {});
      if (input.encryptionCheck && input.schedule) {
        // The key lives in the invite link, which calendar entries made by the server cannot carry.
        throw new AppError("bad_request", "Only a meeting that starts now can be end-to-end encrypted.");
      }
      const settings = MeetingSettings.parse({
        waitingRoom: input.waitingRoom,
        encrypted: Boolean(input.encryptionCheck),
        encryptionCheck: input.encryptionCheck,
        passcodeHash: input.passcode ? await hashPasscode(input.passcode) : null,
      });
      const row = await createMeeting(db, viewer, { title: input.title, schedule: input.schedule, settings });
      return reply.code(201).send({ id: row.id, code: row.code, title: row.title });
    });

    app.get<CodeParams>("/meetings/:code", async (request) => {
      const row = await loadMeeting(request);
      const viewer = request.sessionUser;
      const [hostName, present, viewerRole, recording] = await Promise.all([
        hostNameOf(db, row),
        livekit.presentNames(row.id),
        viewer ? roleFor(db, row, viewer) : Promise.resolve(null),
        roomState.isRecording(row.id),
      ]);
      const summary: MeetingSummary = {
        id: row.id,
        code: row.code,
        title: row.title,
        hostName,
        status: row.status,
        present,
        viewerRole,
        isHost: viewerRole === "host",
        settings: publicSettings(settingsOf(row)),
        kind: row.kind,
        schedule: scheduleOf(row),
        cancelled: row.cancelledAt !== null,
        recording,
      };
      return summary;
    });

    // ----- Scheduling and personal rooms --------------------------------------------------------------

    async function requireOwner(request: FastifyRequest<CodeParams>): Promise<MeetingRow> {
      const viewer = requireAccount(request);
      const row = await loadMeeting(request);
      if (row.hostId !== viewer.id) {
        throw new AppError("forbidden", "Only the host can change this meeting.");
      }
      return row;
    }

    app.patch<CodeParams>("/meetings/:code/schedule", async (request) => {
      const row = await requireOwner(request);
      await updateSchedule(db, row, parse(UpdateScheduleInput, request.body));
      return { ok: true };
    });

    app.delete<CodeParams>("/meetings/:code", async (request) => {
      await cancelMeeting(db, await requireOwner(request));
      return { ok: true };
    });

    /** A calendar file for a scheduled meeting. Anyone with the link can add it; it never holds the passcode. */
    app.get<CodeParams>("/meetings/:code/calendar.ics", async (request, reply) => {
      const row = await loadMeeting(request);
      const schedule = scheduleOf(row);
      if (!schedule || row.cancelledAt) {
        throw new AppError("not_found", "This meeting has no calendar entry.");
      }
      const url = `${config.APP_ORIGIN.replace(/\/$/, "")}/m/${row.code}`;
      return reply
        .header("content-type", "text/calendar; charset=utf-8")
        .header("content-disposition", `attachment; filename="lumio-${row.code}.ics"`)
        .send(buildIcs({ uid: row.id, title: row.title, url, schedule }));
    });

    app.get("/me/room", async (request) => {
      const viewer = requireAccount(request);
      return { code: await ensurePersonalRoom(db, viewer) };
    });

    app.get("/me/upcoming", async (request) => {
      const viewer = requireAccount(request);
      return { meetings: await upcomingMeetings(db, viewer) };
    });

    app.post<CodeParams>(
      "/meetings/:code/join",
      { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
      async (request, reply) => {
        const viewer = requireUser(request);
        const input = parse(JoinInput, request.body);
        const row = await loadMeeting(request);
        if (row.cancelledAt) {
          throw new AppError("forbidden", "This meeting was cancelled.");
        }
        const settings = settingsOf(row);
        const role = await roleFor(db, row, viewer);
        const host = isHostRole(role);
        // Account holders join under their account name; guests pick theirs on the pre-join screen.
        const displayName = viewer.isAnonymous ? input.displayName : viewer.name;

        if (!host) {
          if (await lobby.isRemoved(row.id, viewer.id)) {
            throw new AppError("forbidden", "You were removed from this meeting and cannot rejoin it.");
          }
          if (settings.locked) {
            throw new AppError("forbidden", "This meeting is locked. Ask the host to unlock it.");
          }
          if (settings.passcodeHash && !(await lobby.hasPassedPasscode(row.id, viewer.id))) {
            await checkPasscode(row, viewer, networkOf(request.ip), settings.passcodeHash, input.passcode);
          }
          if (settings.waitingRoom && !(await lobby.isAdmitted(row.id, viewer.id))) {
            await lobby.touch(row.id, { userId: viewer.id, displayName, isGuest: viewer.isAnonymous, since: Date.now() });
            const waiting: WaitingResponse = {
              status: "waiting",
              meeting: { id: row.id, code: row.code, title: row.title },
            };
            return reply.code(202).send(waiting);
          }
        }

        await recordJoin(db, row, viewer, displayName, role);
        const conversationId = await chat.joinMeetingChat(row.id, viewer.id);
        const token = await livekit.mintToken({
          room: row.id,
          identity: viewer.id,
          name: displayName,
          metadata: { role, userId: viewer.id },
          sources: allowedSources(role, settings, false),
        });
        const response: JoinResponse = {
          status: "joined",
          token,
          serverUrl: livekit.publicUrl,
          role,
          identity: viewer.id,
          meeting: { id: row.id, code: row.code, title: row.title },
          conversationId,
        };
        if (!viewer.isAnonymous) {
          await presence.changed(viewer.id);
        }
        return reply.code(200).send(response);
      },
    );

    async function checkPasscode(
      row: MeetingRow,
      viewer: SessionUser,
      network: string,
      hash: string,
      passcode: string | undefined,
    ) {
      if (!passcode) {
        throw new AppError("unauthorized", "This meeting needs a passcode.", { reason: "passcode_required" });
      }
      // Per person, and per network because a guest account costs nothing to replace.
      const byPerson = await lobby.countPasscodeAttempt(row.id, `u:${viewer.id}`);
      const byNetwork = await lobby.countPasscodeAttempt(row.id, `ip:${network}`);
      if (byPerson > MAX_PASSCODE_ATTEMPTS || byNetwork > MAX_PASSCODE_ATTEMPTS_PER_NETWORK) {
        throw new AppError("rate_limited", "Too many wrong passcodes. Try again in 15 minutes.");
      }
      if (!(await verifyPasscode(passcode, hash))) {
        throw new AppError("forbidden", "That passcode is not right.", { reason: "passcode_wrong" });
      }
      await lobby.forgivePasscodeAttempt(row.id, `ip:${network}`);
      await lobby.markPasscodePassed(row.id, viewer.id);
    }

    // ----- Waiting room -------------------------------------------------------------------------------

    /** Waiting browsers check in so stale entries (closed tabs) drop off the host's list. */
    app.post<CodeParams>("/meetings/:code/lobby/heartbeat", async (request) => {
      const viewer = requireUser(request);
      const row = await loadMeeting(request);
      const input = parse(z.object({ displayName: z.string().trim().min(1).max(60) }), request.body);
      if (await lobby.isAdmitted(row.id, viewer.id)) {
        return { admitted: true };
      }
      // Only refreshes an entry created by /join, so its checks (removed, locked, passcode) cannot be skipped.
      if (!(await lobby.isWaiting(row.id, viewer.id))) {
        throw new AppError("not_found", "You are no longer in the waiting room. Try joining again.");
      }
      await lobby.touch(row.id, {
        userId: viewer.id,
        displayName: viewer.isAnonymous ? input.displayName : viewer.name,
        isGuest: viewer.isAnonymous,
        since: Date.now(),
      });
      return { admitted: false };
    });

    app.delete<CodeParams>("/meetings/:code/lobby/me", async (request) => {
      const viewer = requireUser(request);
      const row = await loadMeeting(request);
      await lobby.leave(row.id, viewer.id);
      return { ok: true };
    });

    app.get<CodeParams>("/meetings/:code/lobby", async (request) => {
      const viewer = requireUser(request);
      const row = await loadMeeting(request);
      await requireHost(row, viewer);
      return { waiting: await lobby.list(row.id) };
    });

    app.post<{ Params: { code: string; userId: string } }>("/meetings/:code/lobby/:userId/:decision", async (request) => {
      const viewer = requireUser(request);
      const row = await loadMeeting(request);
      await requireHost(row, viewer);
      const { decision } = parse(z.object({ decision: z.enum(["admit", "deny"]) }), request.params);
      if (decision === "admit") {
        await lobby.admit(row.id, request.params.userId);
      } else {
        await lobby.deny(row.id, request.params.userId);
      }
      return { ok: true };
    });

    // ----- Host controls ------------------------------------------------------------------------------

    app.patch<CodeParams>("/meetings/:code/settings", async (request) => {
      const viewer = requireUser(request);
      const row = await loadMeeting(request);
      await requireHost(row, viewer);
      const input = parse(UpdateMeetingSettingsInput, request.body);
      const current = settingsOf(row);
      const next = { ...current };
      if (input.waitingRoom !== undefined) next.waitingRoom = input.waitingRoom;
      if (input.locked !== undefined) next.locked = input.locked;
      if (input.screenShare !== undefined) next.screenShare = input.screenShare;
      if (input.allowUnmute !== undefined) next.allowUnmute = input.allowUnmute;
      if (input.allowChat !== undefined) next.allowChat = input.allowChat;
      if (input.passcode !== undefined) {
        next.passcodeHash = input.passcode === null ? null : await hashPasscode(input.passcode);
        await lobby.resetPasscodePasses(row.id);
      }
      await saveSettings(db, row, next);
      await moderation.applySettingsToRoom({ ...row, settings: next }, next);
      if (input.allowChat !== undefined) {
        await chat.meetingSettingsChanged(row.id);
      }
      return { settings: publicSettings(next) };
    });

    app.post<TargetParams>("/meetings/:code/participants/:identity", async (request) => {
      const viewer = requireUser(request);
      const row = await loadMeeting(request);
      const role = await requireHost(row, viewer);
      const action = parse(HostAction, request.body);
      if (request.params.identity === viewer.id && action.action !== "lower-hand" && action.action !== "mute") {
        throw new AppError("bad_request", "Use your own controls for that.");
      }
      await moderation.act(row, role, request.params.identity, action);
      if (action.action === "remove") {
        await chat.removeFromMeetingChat(row.id, request.params.identity);
        await sessions.markRemoved(row.id, request.params.identity);
        await sideRooms.expel(row.id, request.params.identity);
        await hub.revoke(request.params.identity, `doc:${row.id}`);
      }
      return { ok: true };
    });

    app.post<CodeParams>("/meetings/:code/hand", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request) => {
      const viewer = requireUser(request);
      const row = await loadMeeting(request);
      const { raised } = parse(HandInput, request.body);
      await moderation.setHand(row, viewer.id, raised);
      return { ok: true };
    });

    app.post<CodeParams>("/meetings/:code/end", async (request) => {
      const viewer = requireUser(request);
      const row = await loadMeeting(request);
      const role = await roleFor(db, row, viewer);
      if (role !== "host") {
        throw new AppError("forbidden", "Only the host can end the meeting for everyone.");
      }
      await moderation.endForAll(row);
      await sideRooms.closeAll(row.id);
      return { ok: true };
    });
  };
}
