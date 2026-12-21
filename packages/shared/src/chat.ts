import { z } from "zod";

/** Meeting chat (persists after the call), one-to-one direct messages, and named channels. */
export const ConversationKind = z.enum(["meeting", "dm", "channel"]);
export type ConversationKind = z.infer<typeof ConversationKind>;

export const MESSAGE_MAX_LENGTH = 4000;
export const MAX_ATTACHMENTS = 10;
/** Largest file a person can share in chat. */
export const FILE_MAX_BYTES = 25 * 1024 * 1024;

/** Quick reactions offered on messages. */
export const CHAT_REACTIONS = ["👍", "❤️", "😂", "🎉", "👀", "🙏", "✅", "🔥", "😮", "😢", "👏", "💯"] as const;
export const ChatReaction = z.enum(CHAT_REACTIONS);
export type ChatReaction = z.infer<typeof ChatReaction>;

/** Mentions are stored in message bodies as `<@userId>` and rendered as "@Name". */
export const MENTION_PATTERN = /<@([A-Za-z0-9_-]{1,64})>/g;

export function mentionedIds(body: string): string[] {
  const ids = new Set<string>();
  for (const match of body.matchAll(MENTION_PATTERN)) {
    if (match[1]) {
      ids.add(match[1]);
    }
  }
  return [...ids];
}

/** Channel names: lowercase words joined by dashes, like "launch-plan". */
export const ChannelName = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value.replace(/^#/, "").replace(/\s+/g, "-"))
  .pipe(
    z
      .string()
      .min(2, "Channel names are at least 2 characters.")
      .max(40, "Channel names are at most 40 characters.")
      .regex(/^[a-z0-9][a-z0-9-]*$/, "Use lowercase letters, numbers and dashes."),
  );

export const Attachment = z.object({
  id: z.string(),
  name: z.string(),
  size: z.number().int(),
  contentType: z.string(),
  isImage: z.boolean(),
});
export type Attachment = z.infer<typeof Attachment>;

export const CallStatus = z.enum(["ringing", "active", "ended", "missed", "cancelled"]);
export type CallStatus = z.infer<typeof CallStatus>;

/** What a call message in a conversation shows ("Call in progress · Join", "Missed call", "Call · 4 min"). */
export const CallSummary = z.object({
  id: z.string(),
  meetingCode: z.string(),
  status: CallStatus,
  callerId: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  /** Seconds from the first answer to the end, when someone answered. */
  durationSeconds: z.number().int().nullable(),
});
export type CallSummary = z.infer<typeof CallSummary>;

export const Message = z.object({
  id: z.string(),
  conversationId: z.string(),
  parentId: z.string().nullable(),
  /** `id` is null when the author's account no longer exists; the name is kept as it was. */
  author: z.object({ id: z.string().nullable(), name: z.string(), isGuest: z.boolean() }),
  kind: z.enum(["text", "call"]),
  body: z.string(),
  mentions: z.array(z.object({ id: z.string(), name: z.string() })),
  reactions: z.array(z.object({ emoji: z.string(), userIds: z.array(z.string()) })),
  attachments: z.array(Attachment),
  replyCount: z.number().int(),
  lastReplyAt: z.string().nullable(),
  call: CallSummary.nullable(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
  /** Echo of the sender's client id, so an optimistic message can be matched with the stored one. */
  clientId: z.string().nullable(),
});
export type Message = z.infer<typeof Message>;

export const ConversationSummary = z.object({
  id: z.string(),
  kind: ConversationKind,
  /** Channel name, the other person's name for a DM, or the meeting title. */
  title: z.string(),
  topic: z.string().nullable(),
  isPrivate: z.boolean(),
  /** The other person in a DM. */
  peer: z.object({ id: z.string(), name: z.string() }).nullable(),
  meeting: z
    .object({ code: z.string(), startedAt: z.string().nullable(), endedAt: z.string().nullable(), status: z.string() })
    .nullable(),
  memberCount: z.number().int(),
  unread: z.number().int(),
  mentions: z.number().int(),
  lastMessageAt: z.string().nullable(),
  createdAt: z.string(),
  /** Whether the viewer may post (meeting chat can be limited to hosts). */
  canPost: z.boolean(),
  /** Why the viewer cannot post, when they cannot. */
  postBlockedReason: z.string().nullable(),
  /** An archived channel stays readable and takes no new messages. */
  archived: z.boolean(),
  /** The viewer runs this channel: they can rename it, archive it and remove people. */
  canManage: z.boolean(),
});
export type ConversationSummary = z.infer<typeof ConversationSummary>;

export const ConversationMember = z.object({
  id: z.string(),
  name: z.string(),
  isGuest: z.boolean(),
});
export type ConversationMember = z.infer<typeof ConversationMember>;

export const ConversationDetail = z.object({
  conversation: ConversationSummary,
  members: z.array(ConversationMember),
  /** The ringing or active call started from this conversation, if any. */
  activeCall: CallSummary.nullable(),
});
export type ConversationDetail = z.infer<typeof ConversationDetail>;

export const SendMessageInput = z.object({
  body: z.string().max(MESSAGE_MAX_LENGTH, `Messages are at most ${MESSAGE_MAX_LENGTH} characters.`).default(""),
  parentId: z.string().max(64).optional(),
  attachmentIds: z.array(z.string().max(64)).max(MAX_ATTACHMENTS).default([]),
  clientId: z.string().max(64).optional(),
});
export type SendMessageInput = z.input<typeof SendMessageInput>;

export const EditMessageInput = z.object({
  body: z.string().trim().min(1, "A message cannot be empty.").max(MESSAGE_MAX_LENGTH),
});

export const MessagePage = z.object({
  messages: z.array(Message),
  /** Older messages exist before the first one. */
  hasMoreBefore: z.boolean(),
  /** Newer messages exist after the last one (only when reading around an older message). */
  hasMoreAfter: z.boolean(),
});
export type MessagePage = z.infer<typeof MessagePage>;

export const MessageQuery = z.object({
  before: z.string().max(64).optional(),
  after: z.string().max(64).optional(),
  around: z.string().max(64).optional(),
  /** Replies in a thread instead of the main timeline. */
  thread: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const CreateChannelInput = z.object({
  name: ChannelName,
  topic: z.string().trim().max(250).optional(),
  isPrivate: z.boolean().default(false),
  memberIds: z.array(z.string().max(64)).max(100).default([]),
});
export type CreateChannelInput = z.input<typeof CreateChannelInput>;

export const ChannelListing = z.object({
  id: z.string(),
  name: z.string(),
  topic: z.string().nullable(),
  memberCount: z.number().int(),
  joined: z.boolean(),
});
export type ChannelListing = z.infer<typeof ChannelListing>;

export const SearchResult = z.object({
  message: Message,
  conversation: z.object({ id: z.string(), kind: ConversationKind, title: z.string() }),
  /** Matching words, for highlighting. */
  terms: z.array(z.string()),
});
export type SearchResult = z.infer<typeof SearchResult>;

export const SearchQuery = z.object({
  q: z.string().trim().min(1, "Type something to search for.").max(200),
  conversationId: z.string().max(64).optional(),
});

/** Splits a search box value into prefix-matchable words (letters and numbers only). */
export function searchTerms(query: string): string[] {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words)].slice(0, 8);
}

export const UpdateChannelInput = z.object({
  name: ChannelName.optional(),
  topic: z.string().trim().max(250).optional(),
  archived: z.boolean().optional(),
});
export type UpdateChannelInput = z.input<typeof UpdateChannelInput>;
