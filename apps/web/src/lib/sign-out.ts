import { disablePush } from "@/features/notifications/push";
import { authClient } from "./auth-client";

/** Signs out, first stopping push messages for this account to this browser. */
export async function signOut(): Promise<void> {
  await disablePush().catch(() => undefined);
  await authClient.signOut();
}
