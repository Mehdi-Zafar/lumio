import { Button } from "@lumio/ui";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { useAppConfig } from "@/lib/use-app-config";

/** Shown only when the server has Google credentials configured. */
export function GoogleButton({ callbackPath }: { callbackPath: string }) {
  const config = useAppConfig();
  const [pending, setPending] = useState(false);
  if (!config.data?.googleSignIn) {
    return null;
  }
  return (
    <Button
      variant="outline"
      loading={pending}
      onClick={() => {
        setPending(true);
        void authClient.signIn.social({ provider: "google", callbackURL: callbackPath });
      }}
    >
      Continue with Google
    </Button>
  );
}
