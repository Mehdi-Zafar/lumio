import type { HTMLAttributes } from "react";
import { cn } from "../cn";

/** Small label used on video tiles ("Sara Ahmed · speaking"). */
export function Chip({ className, ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 truncate rounded-[8px] bg-chip px-2.5 py-1 text-13 font-medium text-text",
        className,
      )}
      {...rest}
    />
  );
}

/** Pill container (agenda pill, status pills). */
export function Pill({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "inline-flex items-center gap-3 rounded-full border border-line bg-surface px-4 py-2 text-14",
        className,
      )}
      {...rest}
    />
  );
}
