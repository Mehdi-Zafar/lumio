import { anonymousClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  basePath: "/api/auth",
  plugins: [anonymousClient()],
});

export type SessionData = typeof authClient.$Infer.Session;

/** Session user with the anonymous-plugin flag typed. */
export function isGuest(session: SessionData | null | undefined): boolean {
  return Boolean((session?.user as { isAnonymous?: boolean | null } | undefined)?.isAnonymous);
}
