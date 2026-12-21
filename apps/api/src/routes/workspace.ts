import { userPreferences, userStatus } from "@lumio/db";
import { eq } from "drizzle-orm";
import { AddContactInput, Preferences, PushSubscriptionInput, PushUnsubscribeInput, StartCallInput, UpdateStatusInput } from "@lumio/shared";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { parse, requireAccount, requireUser } from "../http";
import type { Calls } from "../services/calls";
import type { Contacts } from "../services/contacts";
import type { Notifications } from "../services/notifications";
import type { PresenceService } from "../services/presence";
import type { Push } from "../services/push";

type IdParams = { Params: { id: string } };

/** Contacts, presence and status, ringing calls, notifications and meeting history. */
export function workspaceRoutes(deps: {
  contacts: Contacts;
  presence: PresenceService;
  calls: Calls;
  notifications: Notifications;
  push: Push;
}): FastifyPluginAsync {
  const { contacts, presence, calls, notifications, push } = deps;
  return async (app) => {
    const { db } = app.deps;

    // ----- Preferences -------------------------------------------------------------------------------

    app.get("/me/preferences", async (request) => {
      const viewer = requireAccount(request);
      const rows = await db.select({ data: userPreferences.data }).from(userPreferences).where(eq(userPreferences.userId, viewer.id)).limit(1);
      return { preferences: rows[0] ? Preferences.parse(rows[0].data) : null };
    });

    app.put("/me/preferences", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request) => {
      const viewer = requireAccount(request);
      const data = parse(Preferences, request.body);
      await db
        .insert(userPreferences)
        .values({ userId: viewer.id, data })
        .onConflictDoUpdate({ target: userPreferences.userId, set: { data, updatedAt: new Date() } });
      return { ok: true };
    });

    // ----- Web Push ----------------------------------------------------------------------------------

    app.post("/me/push", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
      const viewer = requireAccount(request);
      await push.subscribe(viewer.id, parse(PushSubscriptionInput, request.body));
      return reply.code(201).send({ ok: true });
    });

    app.delete("/me/push", async (request) => {
      const viewer = requireAccount(request);
      await push.unsubscribe(viewer.id, parse(PushUnsubscribeInput, request.body).endpoint);
      return { ok: true };
    });

    // ----- Contacts and presence ---------------------------------------------------------------------

    app.get("/contacts", async (request) => {
      const viewer = requireAccount(request);
      return { contacts: await contacts.list(viewer) };
    });

    app.post("/contacts", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
      const viewer = requireAccount(request);
      const { email } = parse(AddContactInput, request.body);
      await contacts.add(viewer, email);
      return reply.code(201).send({ ok: true });
    });

    app.delete<IdParams>("/contacts/:id", async (request) => {
      const viewer = requireAccount(request);
      await contacts.remove(viewer, request.params.id);
      return { ok: true };
    });

    app.get("/presence", async (request) => {
      const viewer = requireAccount(request);
      const { ids } = parse(z.object({ ids: z.string().max(7000) }), request.query);
      const wanted = ids.split(",").filter(Boolean).slice(0, 100);
      const allowed = await contacts.visible(viewer.id, wanted);
      return { presence: await presence.lookup(wanted.filter((id) => allowed.has(id))) };
    });

    app.get("/me/status", async (request) => {
      const viewer = requireAccount(request);
      return { presence: await presence.get(viewer.id) };
    });

    app.put("/me/status", async (request) => {
      const viewer = requireAccount(request);
      const input = parse(UpdateStatusInput, request.body);
      await db
        .insert(userStatus)
        .values({ userId: viewer.id, status: input.status, text: input.text || null })
        .onConflictDoUpdate({ target: userStatus.userId, set: { status: input.status, text: input.text || null } });
      await presence.changed(viewer.id);
      return { presence: await presence.get(viewer.id) };
    });

    app.get("/me/meetings", async (request) => {
      const viewer = requireAccount(request);
      return { meetings: await contacts.meetingHistory(viewer) };
    });

    // ----- Notifications -----------------------------------------------------------------------------

    app.get("/notifications", async (request) => {
      const viewer = requireAccount(request);
      return notifications.list(viewer.id);
    });

    app.post("/notifications/read", async (request) => {
      const viewer = requireAccount(request);
      const { ids } = parse(z.object({ ids: z.array(z.string().max(64)).max(200).optional() }), request.body ?? {});
      await notifications.markRead(viewer.id, ids);
      return { ok: true };
    });

    // ----- Calls -------------------------------------------------------------------------------------

    app.post("/calls", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
      const viewer = requireAccount(request);
      const { conversationId } = parse(StartCallInput, request.body);
      return reply.code(201).send(await calls.start(viewer, conversationId));
    });

    app.get("/calls/incoming", async (request) => {
      const viewer = requireUser(request);
      return { calls: viewer.isAnonymous ? [] : await calls.incoming(viewer) };
    });

    app.get<IdParams>("/calls/:id", async (request) => {
      const viewer = requireAccount(request);
      const row = await calls.callRow(request.params.id);
      const state = row ? await calls.stateOf(row) : null;
      if (!state || (state.callerId !== viewer.id && !state.invitees.some((invitee) => invitee.id === viewer.id))) {
        return { call: null };
      }
      return { call: state };
    });

    app.post<IdParams>("/calls/:id/accept", async (request) => {
      const viewer = requireAccount(request);
      return { call: await calls.accept(request.params.id, viewer) };
    });

    app.post<IdParams>("/calls/:id/decline", async (request) => {
      const viewer = requireAccount(request);
      return { call: await calls.decline(request.params.id, viewer) };
    });

    app.post<IdParams>("/calls/:id/cancel", async (request) => {
      const viewer = requireAccount(request);
      return { call: await calls.cancel(request.params.id, viewer) };
    });
  };
}
