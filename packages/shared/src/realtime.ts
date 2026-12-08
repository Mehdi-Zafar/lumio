import { z } from "zod";
import { WaitingParticipant } from "./meetings";

/**
 * Messages on the app WebSocket (/ws). The server pushes events; clients only send pings and
 * subscriptions, which the server authorizes.
 */
export const ClientMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("subscribe"), topic: z.string().max(200) }),
  z.object({ type: z.literal("unsubscribe"), topic: z.string().max(200) }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

export const ServerEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("pong") }),
  z.object({ type: z.literal("subscribed"), topic: z.string() }),
  z.object({ type: z.literal("error"), message: z.string() }),
  /** Sent to hosts of a meeting whenever the waiting list changes. */
  z.object({ type: z.literal("lobby.updated"), meetingId: z.string(), waiting: z.array(WaitingParticipant) }),
  /** Sent to a waiting user. */
  z.object({ type: z.literal("lobby.admitted"), meetingId: z.string() }),
  z.object({ type: z.literal("lobby.denied"), meetingId: z.string() }),
]);
export type ServerEvent = z.infer<typeof ServerEvent>;

export const topics = {
  user: (userId: string) => `user:${userId}`,
  meetingHosts: (meetingId: string) => `meeting:${meetingId}:hosts`,
};

/** Ephemeral in-call events on LiveKit data channels. */
export const DATA_TOPICS = {
  reaction: "lumio.reaction",
  annotation: "lumio.annotation",
} as const;

export const REACTION_EMOJI = ["👍", "👏", "😂", "❤️", "🎉", "😮"] as const;

export const ReactionMessage = z.object({
  emoji: z.enum(REACTION_EMOJI),
});
export type ReactionMessage = z.infer<typeof ReactionMessage>;

/** Normalized (0..1) stroke over a shared screen. */
export const AnnotationMessage = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("stroke"),
    id: z.string().max(40),
    /** Track SID of the screen share being annotated. */
    trackSid: z.string().max(64),
    points: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).max(400),
    done: z.boolean(),
  }),
  z.object({ kind: z.literal("clear"), trackSid: z.string().max(64) }),
]);
export type AnnotationMessage = z.infer<typeof AnnotationMessage>;
