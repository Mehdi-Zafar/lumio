import { z } from "zod";

/** What `PushSubscription.toJSON()` gives in the browser. */
export const PushSubscriptionInput = z.object({
  endpoint: z.url().max(2048),
  keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(128) }),
});
export type PushSubscriptionInput = z.infer<typeof PushSubscriptionInput>;

export const PushUnsubscribeInput = z.object({ endpoint: z.url().max(2048) });

/** The body of a push message, read by the service worker. */
export type PushPayload = {
  title: string;
  body: string;
  /** Where a click leads: a path in this app. */
  url: string;
  /** A later message with the same tag replaces the earlier notification. */
  tag: string;
  requireInteraction?: boolean;
};
