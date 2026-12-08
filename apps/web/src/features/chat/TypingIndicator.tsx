import type { ConversationMember } from "@lumio/shared";
import { useEffect, useState } from "react";
import { useChatStore } from "./chat-store";

function describe(names: string[]): string {
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  return "Several people are typing…";
}

/** "Sara is typing…" under the timeline. Entries expire a few seconds after the last notice. */
export function TypingIndicator({ conversationId, members }: { conversationId: string; members: ReadonlyMap<string, ConversationMember> }) {
  const typing = useChatStore((state) => state.typing[conversationId]);
  const [now, setNow] = useState(() => Date.now());

  const active = Object.entries(typing ?? {}).filter(([, until]) => until > now);
  const hasActive = active.length > 0;
  useEffect(() => {
    if (!hasActive) {
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasActive]);

  const names = active.map(([userId]) => members.get(userId)?.name.split(/\s+/)[0] ?? "Someone");
  return (
    <p aria-live="polite" className="h-5 truncate px-4 text-12 text-muted">
      {names.length > 0 ? describe(names) : ""}
    </p>
  );
}
