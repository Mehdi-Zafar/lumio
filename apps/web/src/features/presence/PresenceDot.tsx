import { describePresence, type Presence } from "@lumio/shared";
import { cn } from "@lumio/ui";
import { usePresence } from "./presence-store";

/** Token-colored dot: teal online, amber away/in a meeting/busy, red do-not-disturb, hollow offline. */
export function presenceTone(presence: Presence | undefined): string {
  if (!presence || presence.state === "offline") {
    return "border-2 border-muted bg-surface";
  }
  if (presence.status === "dnd") {
    return "bg-danger";
  }
  if (presence.inMeeting || presence.status === "busy" || presence.state === "away") {
    return "bg-accent";
  }
  return "bg-teal";
}

export function PresenceDot({ userId, className }: { userId: string; className?: string }) {
  const presence = usePresence(userId);
  const label = describePresence(presence);
  return (
    <span
      role="img"
      aria-label={label}
      title={presence?.statusText ? `${label} · ${presence.statusText}` : label}
      data-presence={presence?.state ?? "offline"}
      className={cn("inline-block size-2.5 shrink-0 rounded-full ring-2 ring-surface", presenceTone(presence), className)}
    />
  );
}
