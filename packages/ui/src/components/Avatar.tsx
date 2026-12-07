import { cn } from "../cn";

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return "?";
  }
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : (words[0]?.[1] ?? "");
  return (first + last).toUpperCase();
}

const tiles = ["bg-tile-1", "bg-tile-2", "bg-tile-3", "bg-tile-4"] as const;

/** Stable placeholder tile color for a participant identity. */
export function tileColorClass(seed: string): string {
  let hash = 0;
  for (const char of seed) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return tiles[hash % tiles.length] ?? "bg-tile-1";
}

export type AvatarProps = { name: string; label?: string; size?: "sm" | "md" | "lg" | "xl"; className?: string };

const sizes = {
  sm: "size-8 text-12",
  md: "size-10 text-14",
  lg: "size-16 text-22",
  xl: "size-32 text-40",
};

export function Avatar({ name, label, size = "md", className }: AvatarProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-surface font-display font-semibold text-text",
        sizes[size],
        className,
      )}
    >
      {label ?? initialsOf(name)}
    </span>
  );
}
