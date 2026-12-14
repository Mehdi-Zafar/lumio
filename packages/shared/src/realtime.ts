import { z } from "zod";
import { Message } from "./chat";
import { WaitingParticipant } from "./meetings";
import { AppNotification, CallState, IncomingCall, Presence } from "./workspace";

/**
 * Messages on the app WebSocket (/ws). The server pushes events; clients only send pings and
 * subscriptions, which the server authorizes.
 */
export const ClientMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("subscribe"), topic: z.string().max(200) }),
  z.object({ type: z.literal("unsubscribe"), topic: z.string().max(200) }),
  /** "I am typing" in a conversation topic this socket is subscribed to. */
  z.object({ type: z.literal("typing"), topic: z.string().max(200) }),
  /** The tab went idle (no input for a while, or hidden) or became active again; drives "away". */
  z.object({ type: z.literal("activity"), idle: z.boolean() }),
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

  // Chat: sent on conversation topics.
  z.object({ type: z.literal("message.created"), message: Message }),
  z.object({ type: z.literal("message.updated"), message: Message }),
  z.object({ type: z.literal("typing"), conversationId: z.string(), userId: z.string() }),
  /** Settings changed (e.g. meeting chat limited to hosts); clients refetch the conversation. */
  z.object({ type: z.literal("conversation.updated"), conversationId: z.string() }),

  // Sent on user topics.
  /** The user was added to a conversation (first DM, channel invite); subscribe to it. */
  z.object({ type: z.literal("conversation.added"), conversationId: z.string() }),
  z.object({ type: z.literal("conversation.removed"), conversationId: z.string() }),
  /** Read from another tab or device. */
  z.object({ type: z.literal("conversation.read"), conversationId: z.string() }),
  z.object({ type: z.literal("call.ringing"), call: IncomingCall }),
  z.object({ type: z.literal("call.updated"), call: CallState }),
  z.object({ type: z.literal("notification.created"), notification: AppNotification }),
  z.object({ type: z.literal("notification.read") }),

  // Sent on presence topics.
  z.object({ type: z.literal("presence"), presence: Presence }),
]);
export type ServerEvent = z.infer<typeof ServerEvent>;

export const topics = {
  user: (userId: string) => `user:${userId}`,
  meetingHosts: (meetingId: string) => `meeting:${meetingId}:hosts`,
  conversation: (conversationId: string) => `conv:${conversationId}`,
  presence: (userId: string) => `presence:${userId}`,
};

/** Ephemeral in-call events on LiveKit data channels. */
export const DATA_TOPICS = {
  reaction: "lumio.reaction",
  annotation: "lumio.annotation",
  caption: "lumio.caption",
  /** Server notices: polls, questions, agenda changes and huddle invitations. */
  activity: "lumio.activity",
  /** Participants telling each other the whiteboard is in use. */
  board: "lumio.board",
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
