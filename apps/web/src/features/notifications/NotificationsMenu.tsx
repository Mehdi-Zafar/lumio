import type { AppNotification, NotificationList } from "@lumio/shared";
import { cn } from "@lumio/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { AtSign, Bell, MessageSquare, PhoneMissed } from "lucide-react";
import { Popover } from "radix-ui";
import { useState } from "react";
import { api } from "@/lib/api";
import { usePushSetting } from "./push";

export const notificationsKey = ["notifications"] as const;

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

function ago(iso: string): string {
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  if (seconds > -60) return "just now";
  if (seconds > -3600) return relative.format(Math.round(seconds / 60), "minute");
  if (seconds > -86400) return relative.format(Math.round(seconds / 3600), "hour");
  return relative.format(Math.round(seconds / 86400), "day");
}

export function describeNotification(notification: AppNotification): string {
  switch (notification.kind) {
    case "mention":
      return `${notification.actor.name} mentioned you in ${notification.context}`;
    case "reply":
      return `${notification.actor.name} replied to your message in ${notification.context}`;
    case "missed_call":
      return `Missed call from ${notification.actor.name}`;
  }
}

const icons = { mention: AtSign, reply: MessageSquare, missed_call: PhoneMissed } as const;

export function useNotifications() {
  return useQuery({ queryKey: notificationsKey, queryFn: () => api<NotificationList>("/notifications") });
}

/** Bell with an unread count; lists mentions, replies and missed calls, and opens where they happened. */
export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const list = useNotifications();
  const push = usePushSetting();
  const unread = list.data?.unread ?? 0;
  const markAll = useMutation({
    mutationFn: (ids?: string[]) => api("/notifications/read", { method: "POST", body: ids ? { ids } : {} }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: notificationsKey }),
  });

  function openNotification(notification: AppNotification) {
    setOpen(false);
    if (!notification.readAt) {
      markAll.mutate([notification.id]);
    }
    if (!notification.conversationId) {
      return;
    }
    void navigate({
      to: "/chat/$conversationId",
      params: { conversationId: notification.conversationId },
      search: notification.threadId
        ? { thread: notification.threadId }
        : notification.messageId && notification.kind !== "missed_call"
          ? { m: notification.messageId }
          : {},
    });
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
          className="relative grid size-11 place-items-center rounded-control text-muted hover:bg-raised hover:text-text"
        >
          <Bell aria-hidden className="size-5" />
          {unread > 0 ? (
            <span className="absolute right-1.5 top-1.5 grid min-w-4.5 place-items-center rounded-full bg-accent px-1 text-12 font-semibold leading-4 text-on-accent">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          aria-label="Notifications"
          className="lumio-fade z-50 flex max-h-[70dvh] w-[min(360px,calc(100vw-24px))] flex-col rounded-card border border-line bg-surface text-text shadow-float"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="font-display text-16 font-semibold">Notifications</h2>
            {unread > 0 ? (
              <button type="button" className="min-h-9 rounded-[10px] px-2 text-13 font-semibold text-accent-text hover:bg-raised" onClick={() => markAll.mutate(undefined)}>
                Mark all read
              </button>
            ) : null}
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {list.data?.notifications.length === 0 ? <li className="px-3 py-6 text-center text-14 text-muted">Nothing new. Mentions, replies and missed calls show up here.</li> : null}
            {list.data?.notifications.map((notification) => {
              const Icon = icons[notification.kind];
              return (
                <li key={notification.id}>
                  <button
                    type="button"
                    data-testid="notification"
                    onClick={() => openNotification(notification)}
                    className={cn("flex w-full gap-3 rounded-[10px] px-3 py-2.5 text-left hover:bg-raised", !notification.readAt && "bg-raised/60")}
                  >
                    <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", notification.kind === "missed_call" ? "text-danger" : "text-accent-text")} />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-14", !notification.readAt && "font-semibold")}>{describeNotification(notification)}</span>
                      {notification.preview ? <span className="block truncate text-13 text-muted">{notification.preview}</span> : null}
                      <span className="block text-12 text-muted">{ago(notification.createdAt)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {push.available ? (
            <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
              <span id="push-label" className="text-13 text-muted">
                Notify me when Lumio is closed
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={push.on}
                aria-labelledby="push-label"
                disabled={push.busy}
                onClick={() => void push.toggle()}
                className={cn("min-h-9 min-w-14 rounded-control px-3 text-13 font-semibold", push.on ? "bg-accent text-on-accent" : "bg-raised hover:bg-raised-hover")}
              >
                {push.on ? "On" : "Off"}
              </button>
            </div>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
