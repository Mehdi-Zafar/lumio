import type { Recap } from "@lumio/shared";
import { Button, Spinner } from "@lumio/ui";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { RecapView } from "@/features/recap/RecapView";
import { api, ApiError } from "@/lib/api";
import { authClient, isGuest } from "@/lib/auth-client";
import { Toaster } from "@/lib/toast";

export const Route = createFileRoute("/recap/$sessionId")({
  component: RecapPage,
});

/** The last transcript lines can arrive a little after a meeting ends. */
const SETTLING_MS = 2 * 60_000;
/** The summary is started a little after that, so a page waiting for one keeps looking for longer. */
const SUMMARY_WAIT_MS = 5 * 60_000;

function stillArriving({ session, recordings, canSummarize, summary }: Recap): boolean {
  if (session.endedAt === null || summary?.status === "writing") {
    return true;
  }
  const since = Date.now() - new Date(session.endedAt).getTime();
  return (
    since < SETTLING_MS ||
    (canSummarize && !summary && since < SUMMARY_WAIT_MS) ||
    recordings.some((recording) => recording.status !== "ready" && recording.status !== "failed")
  );
}

/** The page a meeting leaves behind. */
function RecapPage() {
  const { sessionId } = Route.useParams();
  const session = authClient.useSession();
  const signedIn = Boolean(session.data) && !isGuest(session.data);

  const recap = useQuery({
    queryKey: ["recap", sessionId],
    queryFn: () => api<Recap>(`/sessions/${encodeURIComponent(sessionId)}`),
    enabled: signedIn,
    retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
    // While the meeting runs or a video is being written, the page fills itself in.
    refetchInterval: (query) => (query.state.data && stillArriving(query.state.data) ? 4000 : false),
  });

  let content: ReactNode;
  if (session.isPending || (signedIn && recap.isPending)) {
    content = (
      <p role="status" className="flex items-center gap-3 text-16 text-muted">
        <Spinner /> Loading the meeting…
      </p>
    );
  } else if (!signedIn) {
    content = (
      <Message title="Meeting pages need an account" body="Sign in with the account you joined with to see the recording and transcript.">
        <Link to="/sign-in" className="inline-flex min-h-11 items-center rounded-control bg-accent px-5 font-medium text-on-accent">
          Sign in
        </Link>
      </Message>
    );
  } else if (recap.isError) {
    content = (
      <Message title="This page is not available" body={recap.error instanceof ApiError ? recap.error.message : "We could not load this meeting."}>
        <Button onClick={() => void recap.refetch()}>Try again</Button>
      </Message>
    );
  } else if (recap.data && session.data) {
    content = <RecapView key={sessionId} recap={recap.data} me={session.data.user.id} />;
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[1440px] flex-col gap-6 pad-screen">
      <header className="flex items-center justify-between gap-4">
        <Link to="/" className="inline-flex min-h-11 items-center font-display text-22 text-accent-text">
          Lumio
        </Link>
        <ThemeSwitcher />
      </header>
      <main>{content}</main>
      <Toaster />
    </div>
  );
}

function Message({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <div role="alert" className="mx-auto flex max-w-sm flex-col items-center gap-4 py-16 text-center">
      <h1 className="text-22">{title}</h1>
      <p className="text-muted">{body}</p>
      {children}
    </div>
  );
}
