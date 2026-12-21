import { randomUUID } from "node:crypto";
import { pushSubscription, userStatus, type Database } from "@lumio/db";
import { AppError, type PushPayload, type PushSubscriptionInput } from "@lumio/shared";
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { sendNotification } from "web-push";
import type { Config } from "../config";

type Log = { warn: (details: object, message: string) => void };

/** The push services of the major browsers. A subscription elsewhere would make this server call any URL. */
const PUSH_HOSTS = ["fcm.googleapis.com", "android.googleapis.com", "push.services.mozilla.com", "notify.windows.com", "push.apple.com"];
/** Browsers kept per person; signing in on more forgets the oldest. */
const MAX_PER_USER = 10;

/** Web Push, so calls and mentions reach someone with no Lumio tab open. Off without VAPID keys. */
export function createPush(db: Database, config: Config, log: Log) {
  const publicKey = config.VAPID_PUBLIC_KEY ?? "";
  const privateKey = config.VAPID_PRIVATE_KEY ?? "";
  const enabled = publicKey !== "" && privateKey !== "";
  const extraHosts = config.PUSH_EXTRA_HOSTS.split(",").map((host) => host.trim()).filter(Boolean);

  function accepted(endpoint: string): boolean {
    const url = new URL(endpoint);
    if (url.protocol !== "https:") {
      return false;
    }
    return extraHosts.includes(url.host) || (url.port === "" && PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`)));
  }

  async function subscribe(userId: string, input: PushSubscriptionInput): Promise<void> {
    if (!enabled) {
      throw new AppError("unavailable", "Notifications are not set up on this server.");
    }
    if (!accepted(input.endpoint)) {
      throw new AppError("bad_request", "That push service is not supported.");
    }
    const values = { userId, p256dh: input.keys.p256dh, auth: input.keys.auth };
    await db
      .insert(pushSubscription)
      .values({ id: randomUUID(), endpoint: input.endpoint, ...values })
      .onConflictDoUpdate({ target: pushSubscription.endpoint, set: { ...values, createdAt: new Date() } });
    const kept = db
      .select({ id: pushSubscription.id })
      .from(pushSubscription)
      .where(eq(pushSubscription.userId, userId))
      .orderBy(desc(pushSubscription.createdAt))
      .limit(MAX_PER_USER);
    await db.delete(pushSubscription).where(and(eq(pushSubscription.userId, userId), notInArray(pushSubscription.id, kept)));
  }

  async function unsubscribe(userId: string, endpoint: string): Promise<void> {
    await db.delete(pushSubscription).where(and(eq(pushSubscription.userId, userId), eq(pushSubscription.endpoint, endpoint)));
  }

  async function deliver(row: typeof pushSubscription.$inferSelect, payload: PushPayload, ttlSeconds: number): Promise<void> {
    try {
      await sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, JSON.stringify(payload), {
        vapidDetails: { subject: config.VAPID_SUBJECT, publicKey, privateKey },
        TTL: ttlSeconds,
        urgency: "high",
        timeout: 10_000,
      });
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        // The browser dropped this subscription.
        await db.delete(pushSubscription).where(eq(pushSubscription.id, row.id));
        return;
      }
      // The endpoint is a capability URL, so it is not logged.
      log.warn({ status: status ?? "network" }, "push message not delivered");
    }
  }

  /** Sends to every browser of these people, except those on "do not disturb". Never throws. */
  async function send(userIds: string[], payload: PushPayload, ttlSeconds: number): Promise<void> {
    if (!enabled || userIds.length === 0) {
      return;
    }
    try {
      const quiet = await db
        .select({ userId: userStatus.userId })
        .from(userStatus)
        .where(and(inArray(userStatus.userId, userIds), eq(userStatus.status, "dnd")));
      const silent = new Set(quiet.map((row) => row.userId));
      const wanted = userIds.filter((id) => !silent.has(id));
      if (wanted.length === 0) {
        return;
      }
      const rows = await db.select().from(pushSubscription).where(inArray(pushSubscription.userId, wanted));
      await Promise.all(rows.map((row) => deliver(row, payload, ttlSeconds)));
    } catch (error) {
      log.warn({ err: error instanceof Error ? error.message : error }, "push failed");
    }
  }

  return { enabled, publicKey: enabled ? publicKey : null, subscribe, unsubscribe, send };
}

export type Push = ReturnType<typeof createPush>;
