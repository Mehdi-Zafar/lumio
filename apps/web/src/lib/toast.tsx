import { cn } from "@lumio/ui";
import { X } from "lucide-react";
import { useEffect } from "react";
import { create } from "zustand";

export type Toast = { id: number; message: string; tone: "info" | "success" | "warning"; action?: { label: string; run: () => void } };

type ToastState = {
  toasts: Toast[];
  push: (toast: Omit<Toast, "id">) => void;
  dismiss: (id: number) => void;
};

let nextId = 1;

export const useToasts = create<ToastState>((set) => ({
  toasts: [],
  push: (toast) => set((state) => ({ toasts: [...state.toasts.slice(-3), { ...toast, id: nextId++ }] })),
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));

export function toast(message: string, tone: Toast["tone"] = "info", action?: Toast["action"]): void {
  useToasts.getState().push({ message, tone, ...(action ? { action } : {}) });
}

/** Stack of short notices at the top of the screen; each one is also read out by screen readers. */
export function Toaster() {
  const toasts = useToasts((state) => state.toasts);
  return (
    <div
      aria-live="polite"
      className="lumio-toaster pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center gap-2 px-3 pt-[env(safe-area-inset-top)]"
    >
      {toasts.map((item) => (
        <ToastItem key={item.id} item={item} />
      ))}
    </div>
  );
}

function ToastItem({ item }: { item: Toast }) {
  const dismiss = useToasts((state) => state.dismiss);
  useEffect(() => {
    const timer = window.setTimeout(() => dismiss(item.id), item.action ? 9000 : 4500);
    return () => window.clearTimeout(timer);
  }, [dismiss, item.id, item.action]);
  return (
    <div
      role="status"
      className={cn(
        "lumio-pop pointer-events-auto flex max-w-md items-center gap-3 rounded-card border bg-surface px-4 py-2.5 text-14 shadow-float",
        item.tone === "success" && "border-teal",
        item.tone === "warning" && "border-accent",
        item.tone === "info" && "border-line",
      )}
    >
      <span>{item.message}</span>
      {item.action ? (
        <button
          type="button"
          className="min-h-9 shrink-0 rounded-[10px] px-2 font-semibold text-accent-text hover:bg-raised"
          onClick={() => {
            item.action?.run();
            dismiss(item.id);
          }}
        >
          {item.action.label}
        </button>
      ) : null}
      <button
        type="button"
        aria-label="Dismiss"
        className="grid size-9 shrink-0 place-items-center rounded-[10px] text-muted hover:bg-raised"
        onClick={() => dismiss(item.id)}
      >
        <X aria-hidden className="size-4" />
      </button>
    </div>
  );
}
