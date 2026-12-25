import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { isCallActive } from "@/features/call/call-active";
import { IncomingCalls } from "@/features/calls/IncomingCalls";
import { ChatSync } from "@/features/chat/ChatSync";
import { describeNotification, notificationsKey } from "@/features/notifications/NotificationsMenu";
import { usePreferenceSync } from "@/features/preferences/use-preference-sync";
import { usePushSync } from "@/features/notifications/push";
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

/** A click on a push notification arrives from the service worker. */
function useOpenFromNotification(): void {
  const router = useRouter();
  useEffect(() => {
    if (!("serviceWorker" in navigator)) {
      return;
    }
    const onMessage = (event: MessageEvent<{ type?: string; url?: string }>) => {
      const { type, url } = event.data ?? {};
      // Never navigate away from a meeting; calls ring inside the app anyway.
      if (type === "lumio:open" && url?.startsWith("/") && url !== "/" && !window.location.pathname.startsWith("/m/")) {
        router.history.push(url);
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [router]);
}

function AccountServices({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  useActivityReporter();
  usePreferenceSync(userId);
  usePushSync();
  useOpenFromNotification();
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
          onClick: () => {
            // Never leave a call because a notification was clicked.
            if (notification.conversationId && !isCallActive()) {
              router.history.push(`/chat/${notification.conversationId}${notification.threadId ? `?thread=${notification.threadId}` : ""}`);
            }
          },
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
