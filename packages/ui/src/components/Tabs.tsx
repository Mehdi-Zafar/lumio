import { Tabs as RadixTabs } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../cn";

export const Tabs = RadixTabs.Root;
export const TabsContent = RadixTabs.Content;

export function TabsList({ className, ...rest }: ComponentProps<typeof RadixTabs.List>) {
  return <RadixTabs.List className={cn("flex flex-wrap gap-1.5", className)} {...rest} />;
}

/** Pill tab, filled with accent when active (Outcomes / Chat / Notes / People). */
export function TabsTrigger({ className, ...rest }: ComponentProps<typeof RadixTabs.Trigger>) {
  return (
    <RadixTabs.Trigger
      className={cn(
        "relative inline-flex min-h-11 items-center gap-1.5 rounded-control bg-raised px-3 text-16 font-medium text-text",
        "transition-colors transition-lumio hover:bg-raised-hover",
        "data-[state=active]:bg-accent data-[state=active]:text-on-accent",
        className,
      )}
      {...rest}
    />
  );
}
