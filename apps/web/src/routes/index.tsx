import { extractMeetingCode, type MeetingHistoryEntry } from "@lumio/shared";
import { Button, Spinner, TextField } from "@lumio/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { LogOut, MessagesSquare, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { FormError } from "@/components/AuthLayout";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { badgeCount } from "@/features/chat/ChatSync";
import { useConversations } from "@/features/chat/Sidebar";
import { api, ApiError } from "@/lib/api";
import { authClient, isGuest } from "@/lib/auth-client";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  const session = authClient.useSession();
  const navigate = useNavigate();
  const signedIn = Boolean(session.data) && !isGuest(session.data);

  const createMeeting = useMutation({
    mutationFn: () => api<{ code: string }>("/meetings", { method: "POST", body: {} }),
    onSuccess: ({ code }) => navigate({ to: "/m/$code", params: { code } }),
  });

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 pad-screen">
        <span className="font-display text-22 text-accent-text">Lumio</span>
        <div className="flex items-center gap-3">
          <ThemeSwitcher className="hidden sm:inline-flex" />
          {session.isPending ? (
            <Spinner label="Loading account" />
          ) : signedIn ? (
            <>
              <ChatLink />
              <span className="hidden text-14 text-muted sm:inline">{session.data?.user.name}</span>
              <Button
                variant="ghost"
                size="sm"
                icon={<LogOut aria-hidden className="size-4" />}
                onClick={() => void authClient.signOut().then(() => session.refetch())}
              >
                Sign out
              </Button>
            </>
          ) : (
            <Link to="/sign-in" className="text-14 font-medium text-accent-text hover:underline">
              Sign in
            </Link>
          )}
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-12 pad-screen md:grid-cols-[1.2fr_1fr]">
        <section className="flex flex-col gap-5">
          <h1 className="text-40 leading-tight">Meetings that leave something behind.</h1>
          <p className="max-w-md text-16 text-muted">
            Calm video calls with a warm light on whoever is speaking, and decisions, tasks and moments you can find
            later.
          </p>
          {signedIn ? (
            <div className="flex flex-col items-start gap-3">
              <Button
                variant="accent"
                size="lg"
                icon={<Plus aria-hidden className="size-5" />}
                loading={createMeeting.isPending}
                onClick={() => createMeeting.mutate()}
              >
                New meeting
              </Button>
              <FormError message={createMeeting.error instanceof ApiError ? createMeeting.error.message : null} />
              <RecentMeetings />
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              <Link
                to="/sign-up"
                className="inline-flex min-h-11 items-center rounded-control bg-accent px-5 text-16 font-medium text-on-accent"
              >
                Create a free account
              </Link>
              <Link
                to="/sign-in"
                className="inline-flex min-h-11 items-center rounded-control bg-raised px-5 text-16 font-medium text-text hover:bg-raised-hover"
              >
                Sign in
              </Link>
            </div>
          )}
        </section>
        <JoinByCode />
      </main>
    </div>
  );
}

function JoinByCode() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | undefined>();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = String(new FormData(event.currentTarget).get("code") ?? "");
    const code = extractMeetingCode(raw);
    if (!code) {
      setError("Paste an invite link or a code like kqd-mvwx-pta.");
      return;
    }
    setError(undefined);
    void navigate({ to: "/m/$code", params: { code } });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5" noValidate>
      <h2 className="text-18">Join a meeting</h2>
      <TextField
        label="Meeting code or link"
        name="code"
        placeholder="kqd-mvwx-pta"
        autoComplete="off"
        error={error}
      />
      <Button type="submit">Continue</Button>
      <p className="text-13 text-muted">No account needed to join as a guest.</p>
    </form>
  );
}

function ChatLink() {
  const conversations = useConversations();
  const count = badgeCount(conversations.data ?? []);
  return (
    <Link
      to="/chat"
      aria-label={count > 0 ? `Chat, ${count} unread` : "Chat"}
      className="relative inline-flex min-h-11 items-center gap-2 rounded-control bg-raised px-4 text-14 font-medium hover:bg-raised-hover"
    >
      <MessagesSquare aria-hidden className="size-4" />
      Chat
      {count > 0 ? (
        <span aria-hidden className="grid min-w-5 place-items-center rounded-full bg-accent px-1.5 text-12 font-semibold leading-5 text-on-accent">
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </Link>
  );
}

const meetingDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Meeting history: the last few meetings, with their chat (which persists after the call). */
function RecentMeetings() {
  const history = useQuery({
    queryKey: ["me", "meetings"],
    queryFn: async () => (await api<{ meetings: MeetingHistoryEntry[] }>("/me/meetings")).meetings,
  });
  const meetings = history.data?.slice(0, 5) ?? [];
  if (meetings.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="recent-heading" className="mt-4 w-full max-w-md">
      <h2 id="recent-heading" className="mb-2 text-12 font-semibold uppercase tracking-wide text-muted">
        Recent meetings
      </h2>
      <ul className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
        {meetings.map((entry) => (
          <li key={entry.meetingId} className="flex min-h-14 items-center gap-3 px-4 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-14 font-medium">{entry.title}</span>
              <span className="block text-12 text-muted">{meetingDate.format(new Date(entry.joinedAt))}</span>
            </span>
            {entry.conversationId ? (
              <Link
                to="/chat/$conversationId"
                params={{ conversationId: entry.conversationId }}
                className="inline-flex min-h-9 items-center rounded-control px-3 text-13 font-semibold text-accent-text hover:bg-raised"
              >
                Chat
              </Link>
            ) : null}
            <Link
              to="/m/$code"
              params={{ code: entry.code }}
              className="inline-flex min-h-9 items-center rounded-control bg-raised px-3 text-13 font-semibold hover:bg-raised-hover"
            >
              Rejoin
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
