import { useDataChannel } from "@livekit/components-react";
import { DATA_TOPICS, ReactionMessage, type REACTION_EMOJI } from "@lumio/shared";
import { useCallback } from "react";
import { create } from "zustand";
import { announce } from "@/lib/announce";

export type Reaction = { id: number; identity: string; name: string; emoji: (typeof REACTION_EMOJI)[number] };

type ReactionState = { reactions: Reaction[]; add: (reaction: Omit<Reaction, "id">) => void; remove: (id: number) => void };

let nextId = 1;
const VISIBLE_MS = 4000;

export const useReactionStore = create<ReactionState>((set) => ({
  reactions: [],
  add: (reaction) => {
    const id = nextId++;
    set((state) => ({ reactions: [...state.reactions.slice(-20), { ...reaction, id }] }));
    window.setTimeout(() => set((state) => ({ reactions: state.reactions.filter((r) => r.id !== id) })), VISIBLE_MS);
  },
  remove: (id) => set((state) => ({ reactions: state.reactions.filter((r) => r.id !== id) })),
}));

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Shows reactions from others. Mount exactly once per call: a second listener would show each one twice. */
export function useReactionReceiver(): void {
  const add = useReactionStore((state) => state.add);
  useDataChannel(DATA_TOPICS.reaction, (message) => {
    const sender = message.from;
    if (!sender) {
      return;
    }
    try {
      const parsed = ReactionMessage.safeParse(JSON.parse(decoder.decode(message.payload)));
      if (parsed.success) {
        const name = sender.name || sender.identity;
        add({ identity: sender.identity, name, emoji: parsed.data.emoji });
        announce(`${name} reacted ${parsed.data.emoji}`);
      }
    } catch {
      // Ignore malformed packets.
    }
  });
}

/** Returns a function that sends this person's reaction; the dock and the command palette both use it. */
export function useSendReaction() {
  const add = useReactionStore((state) => state.add);
  const { send } = useDataChannel(DATA_TOPICS.reaction);

  return useCallback(
    async (emoji: Reaction["emoji"], self: { identity: string; name: string }) => {
      await send(encoder.encode(JSON.stringify({ emoji } satisfies ReactionMessage)), { reliable: true });
      add({ identity: self.identity, name: self.name, emoji });
    },
    [send, add],
  );
}

export function useReactionsFor(identity: string): Reaction[] {
  const all = useReactionStore((state) => state.reactions);
  return all.filter((reaction) => reaction.identity === identity);
}
