import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { isCallActive } from "@/features/call/call-active";
import { toast } from "@/lib/toast";
import { platform } from "@/platform";

/**
 * Desktop app: opens what a lumio:// link or a clicked notification points at. A call in progress is never
 * left behind by a link; the person is told instead.
 */
export function useOpenFromShell(): void {
  const router = useRouter();
  useEffect(
    () =>
      platform().onOpenPath((path) => {
        if (!path.startsWith("/") || path.startsWith("//")) {
          return;
        }
        if (isCallActive()) {
          if (!path.startsWith(window.location.pathname)) {
            toast("Leave this meeting first to open that link.", "warning");
          }
          return;
        }
        router.history.push(path);
      }),
    [router],
  );
}
