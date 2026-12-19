import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { IncomingCalls } from "@/features/calls/IncomingCalls";
import { ChatSync } from "@/features/chat/ChatSync";
import { describeNotification, notificationsKey } from "@/features/notifications/NotificationsMenu";
import { usePreferenceSync } from "@/features/preferences/use-preference-sync";
import { applyPresenceEvent, usePresenceStore } from "@/features/presence/presence-store";
import { authClient, isGuest } from "@/lib/auth-client";
import { realtime, useRealtime } from "@/lib/realtime";
import { platform } from "@/platform";

const IDLE_AFTER_MS = 5 * 60 * 1000;

/** Reports this tab as idle after a few minutes without input; the server turns that into "away". */
function useActivityReporter(): void {
  useEffect(() => {
    let lastInput = Date.now();
    const onInput = () => {
      lastInput = Date.now();
      realtime.setIdle(false);
    };
    const check = () => realtime.setIdle(Date.now() - lastInput > IDLE_AFTER_MS);
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
    for (const name of events) {
      window.addEventListener(name, onInput, { passive: true });
    }
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, 30_000);
    return () => {
      for (const name of events) {
        window.removeEventListener(name, onInput);
      }
      document.removeEventListener("visibilitychange", check);
      window.clearInterval(timer);
    };
  }, []);
}

function AccountServices({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  useActivityReporter();
  usePreferenceSync(userId);
  useRealtime(null, (event) => {
    if (event.type === "presence") {
      applyPresenceEvent(event.presence);
      return;
    }
    if (event.type === "notification.read") {
      void queryClient.invalidateQueries({ queryKey: notificationsKey });
      return;
    }
    if (event.type === "notification.created") {
      void queryClient.invalidateQueries({ queryKey: notificationsKey });
      const dnd = usePresenceStore.getState().byUser[userId]?.status === "dnd";
      const notification = event.notification;
      if (document.visibilityState === "hidden" && !dnd && notification.kind !== "missed_call") {
        platform().notify({
          title: describeNotification(notification),
          body: notification.preview,
          tag: `notification-${notification.id}`,
          onClick: () =>
            notification.conversationId
              ? window.location.assign(
                  `/chat/${notification.conversationId}${notification.threadId ? `?thread=${notification.threadId}` : ""}`,
                )
              : undefined,
        });
      }
    }
  });
  return <IncomingCalls userId={userId} />;
}

/**
 * App-wide realtime services for whoever is signed in: chat sync for everyone (guests use it for meeting
 * chat); presence, incoming calls and notifications for account holders.
 */
export function AppServices() {
  const session = authClient.useSession();
  const user = session.data?.user;
  if (!user) {
    return null;
  }
  const account = !isGuest(session.data);
  return (
    <>
      <ChatSync key={`chat-${user.id}`} userId={user.id} followAll={account} />
      {account ? <AccountServices key={`account-${user.id}`} userId={user.id} /> : null}
    </>
  );
}
