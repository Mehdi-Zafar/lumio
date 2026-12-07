import { Dialog as RadixDialog } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "../cn";

export type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  className?: string;
};

/** Centered modal on desktop, bottom sheet on small screens. */
export function Dialog({ open, onOpenChange, title, description, children, className }: DialogProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="lumio-fade fixed inset-0 z-50 bg-scrim" />
        <RadixDialog.Content
          className={cn(
            "lumio-pop fixed z-50 flex max-h-[85dvh] flex-col gap-4 overflow-y-auto border border-line bg-surface p-5 text-text shadow-float",
            "inset-x-0 bottom-0 rounded-t-panel pb-[max(20px,env(safe-area-inset-bottom))]",
            "sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[min(480px,calc(100vw-40px))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-panel",
            className,
          )}
        >
          <RadixDialog.Title className="font-display text-18 font-semibold">{title}</RadixDialog.Title>
          {description ? (
            <RadixDialog.Description className="text-14 text-muted">{description}</RadixDialog.Description>
          ) : (
            <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
          )}
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export const DialogClose = RadixDialog.Close;
