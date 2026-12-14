import { z } from "zod";

/**
 * Side rooms are separate media rooms that belong to a meeting: breakout rooms and private side huddles.
 * People stay connected to the main room while they are in one, so the meeting itself carries on.
 */
export const SideRoomKind = z.enum(["breakout", "huddle"]);
export type SideRoomKind = z.infer<typeof SideRoomKind>;

export const SideRoomRef = z.object({ kind: SideRoomKind, id: z.string().regex(/^[a-z0-9]{4,32}$/) });
export type SideRoomRef = z.infer<typeof SideRoomRef>;

export const BreakoutRoom = z.object({ id: z.string(), name: z.string() });
export type BreakoutRoom = z.infer<typeof BreakoutRoom>;

export const Breakouts = z.object({
  rooms: z.array(BreakoutRoom),
  /** userId → room id. People without an entry stay in the main room. */
  assignments: z.record(z.string(), z.string()),
});
export type Breakouts = z.infer<typeof Breakouts>;

export const MAX_BREAKOUT_ROOMS = 20;

export const OpenBreakoutsInput = z.object({
  names: z.array(z.string().trim().min(1, "Name every room.").max(40)).min(1).max(MAX_BREAKOUT_ROOMS),
  /** userId → index into `names`. */
  assignments: z.record(z.string().max(64), z.number().int().min(0)).default({}),
});
export type OpenBreakoutsInput = z.input<typeof OpenBreakoutsInput>;
export type OpenBreakouts = z.output<typeof OpenBreakoutsInput>;

export const AssignBreakoutInput = z.object({ userId: z.string().max(64), roomId: z.string().max(40).nullable() });
export type AssignBreakoutInput = z.infer<typeof AssignBreakoutInput>;

export const HuddleInput = z.object({
  /** The person to invite. */
  identity: z.string().min(1).max(64),
  /** Set to bring someone into a huddle you are already in. */
  huddleId: SideRoomRef.shape.id.optional(),
});
export type HuddleInput = z.infer<typeof HuddleInput>;

export const SideRoomJoin = z.object({ token: z.string(), serverUrl: z.string() });
export type SideRoomJoin = z.infer<typeof SideRoomJoin>;

/** Splits people into `count` rooms as evenly as possible, in the order given. */
export function spreadEvenly(userIds: readonly string[], count: number): Record<string, number> {
  const result: Record<string, number> = {};
  userIds.forEach((userId, index) => {
    result[userId] = index % Math.max(1, count);
  });
  return result;
}
