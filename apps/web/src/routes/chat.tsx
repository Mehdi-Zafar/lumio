import { Spinner } from "@lumio/ui";
import { createFileRoute, Link, Outlet, useMatches } from "@tanstack/react-router";
import { Sidebar } from "@/features/chat/Sidebar";
import { useMediaQuery } from "@/lib/use-media-query";
import { authClient, isGuest } from "@/lib/auth-client";
import { Toaster } from "@/lib/toast";

export const Route = createFileRoute("/chat")({
  component: ChatLayout,
});

/** Workspace shell: sidebar and the open conversation. On phones one of the two fills the screen. */
function ChatLayout() {
  const session = authClient.useSession();
  const wide = useMediaQuery("(min-width: 768px)");
  const matches = useMatches();
  const leaf = matches.at(-1);
  const atIndex = leaf?.routeId === "/chat/";
  const activeId = leaf && "conversationId" in leaf.params ? String(leaf.params.conversationId) : null;

  if (session.isPending) {
    return (
      <main className="grid min-h-dvh place-items-center" role="status">
        <span className="flex items-center gap-3 text-16 text-muted">
          <Spinner /> Loading…
        </span>
      </main>
    );
  }
  if (!session.data || isGuest(session.data)) {
    return (
      <main className="grid min-h-dvh place-items-center pad-screen">
        <div className="flex max-w-sm flex-col items-center gap-4 text-center">
          <h1 className="text-22">Chat needs an account</h1>
          <p className="text-muted">Sign in to message people, join channels and get calls. Meeting chat is open to guests inside the call.</p>
          <div className="flex gap-3">
            <Link to="/sign-in" className="inline-flex min-h-11 items-center rounded-control bg-accent px-5 font-medium text-on-accent">
              Sign in
            </Link>
            <Link to="/sign-up" className="inline-flex min-h-11 items-center rounded-control bg-raised px-5 font-medium text-text">
              Create account
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const user = session.data.user;
  const showSidebar = wide || atIndex;
  const showMain = wide || !atIndex;
  return (
    <div className="flex h-dvh overflow-hidden bg-bg">
      {showSidebar ? (
        <div className={wide ? "w-[300px] shrink-0 border-r border-line" : "w-full"}>
          <Sidebar userId={user.id} name={user.name} activeId={activeId} />
        </div>
      ) : null}
      {showMain ? (
        <main className="flex min-w-0 flex-1 flex-col bg-surface">
          <Outlet />
        </main>
      ) : null}
      <Toaster />
    </div>
  );
}
