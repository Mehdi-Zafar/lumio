import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Link, Outlet } from "@tanstack/react-router";
import { Button } from "@lumio/ui";
import { CommandPalette } from "@/features/commands/CommandPalette";
import { CustomizeDialog } from "@/features/preferences/CustomizeDialog";
import { AppServices } from "@/features/workspace/AppServices";
import { useOpenFromShell } from "@/features/workspace/use-open-from-shell";

export type RouterContext = { queryClient: QueryClient };

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: NotFound,
  errorComponent: ({ error, reset }) => (
    <RouteError message={error instanceof Error ? error.message : "Unexpected error."} onRetry={reset} />
  ),
});

function RootLayout() {
  useOpenFromShell();
  return (
    <>
      <Outlet />
      <AppServices />
      <CommandPalette />
      <CustomizeDialog />
      {/* Polite live region used by announce() for screen reader updates. */}
      <div id="lumio-announcer" aria-live="polite" aria-atomic="true" className="sr-only" />
    </>
  );
}

function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center pad-screen">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <h1 className="text-22">Page not found</h1>
        <p className="text-muted">That link does not lead anywhere in Lumio.</p>
        <Link to="/" className="font-medium text-accent-text underline-offset-4 hover:underline">
          Go home
        </Link>
      </div>
    </main>
  );
}

export function RouteError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center pad-screen">
      <div role="alert" className="flex max-w-sm flex-col items-center gap-4 text-center">
        <h1 className="text-22">Something went wrong</h1>
        <p className="text-muted">{message}</p>
        {onRetry ? <Button onClick={onRetry}>Try again</Button> : null}
      </div>
    </main>
  );
}
