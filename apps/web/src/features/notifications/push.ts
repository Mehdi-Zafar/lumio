import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useAppConfig } from "@/lib/use-app-config";
import { platform } from "@/platform";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

async function save(subscription: PushSubscription): Promise<void> {
  await api("/me/push", { method: "POST", body: subscription.toJSON() });
}

/** Removes this browser's subscription, on the server and in the browser. Used when turning off and signing out. */
export async function disablePush(): Promise<void> {
  const subscription = await platform().pushSubscription();
  if (!subscription) {
    return;
  }
  await api("/me/push", { method: "DELETE", body: { endpoint: subscription.endpoint } });
  await subscription.unsubscribe();
}

/** Tells the server about this browser again, in case it forgot or another account subscribed it earlier. */
export function usePushSync(): void {
  const config = useAppConfig();
  const enabled = Boolean(config.data?.pushPublicKey);
  useEffect(() => {
    if (!enabled || platform().notificationPermission() !== "granted") {
      return;
    }
    void platform()
      .pushSubscription()
      .then((subscription) => (subscription ? save(subscription) : undefined))
      .catch(() => undefined);
  }, [enabled]);
}

/** The "notify me when Lumio is closed" switch. `available` is false where it cannot work. */
export function usePushSetting() {
  const config = useAppConfig();
  const publicKey = config.data?.pushPublicKey ?? null;
  const available = publicKey !== null && platform().supportsPush();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (available) {
      void platform()
        .pushSubscription()
        .then((subscription) => setOn(subscription !== null && platform().notificationPermission() === "granted"));
    }
  }, [available]);

  const toggle = useCallback(async () => {
    if (!publicKey) {
      return;
    }
    setBusy(true);
    try {
      if (on) {
        await disablePush();
        setOn(false);
        return;
      }
      if ((await platform().requestNotificationPermission()) !== "granted") {
        toast("Notifications are blocked. Allow them for this site in your browser settings.", "warning");
        return;
      }
      await save(await platform().subscribePush(keyBytes(publicKey)));
      setOn(true);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : "This browser could not turn notifications on.", "warning");
    } finally {
      setBusy(false);
    }
  }, [publicKey, on]);

  return { available, on, busy, toggle };
}
