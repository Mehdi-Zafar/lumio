import type { SessionRef } from "@lumio/shared";
import { Button } from "@lumio/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { api } from "@/lib/api";
import type { CallEnd } from "./use-call-room";

const copy: Record<CallEnd["kind"], { title: string; body: string }> = {
  left: { title: "You left the meeting", body: "Your camera and microphone are off." },
  duplicate: {
    title: "You joined from somewhere else",
    body: "This meeting was opened in another tab or device, so this one was disconnected.",
  },
  removed: { title: "You were removed from the meeting", body: "The host removed you from this call." },
  ended: { title: "The meeting has ended", body: "The host ended the meeting for everyone." },
  failed: { title: "Connection lost", body: "" },
};

export function CallEnded({
  end,
  title,
  onRejoin,
  chatId,
  code,
}: {
  end: CallEnd;
  code: string;
  title: string;
  onRejoin: () => void;
  /** The meeting chat, for account holders (it persists after the call). */
  chatId: string | null;
}) {
  const text = copy[end.kind];
  const body = end.kind === "failed" ? end.message : text.body;
  const canRejoin = end.kind !== "removed";
  // Account holders can open the page of the run they were just in (chatId is null for guests).
  const sessions = useQuery({
    queryKey: ["meeting-sessions", code],
    queryFn: async () => (await api<{ sessions: SessionRef[] }>(`/meetings/${code}/sessions`)).sessions,
    enabled: chatId !== null && end.kind !== "removed",
    staleTime: 0,
  });
  const latest = sessions.data?.[0];
  return (
    <main className="grid min-h-dvh place-items-center pad-screen">
      <div className="flex max-w-md flex-col items-center gap-5 text-center">
        <p className="font-display text-22 text-accent-text">Lumio</p>
        <h1 className="text-40 leading-tight">{text.title}</h1>
        <p className="text-16 text-muted">
          {body} {end.kind === "left" ? `Thanks for joining ${title}.` : ""}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          {canRejoin ? (
            <Button variant="accent" size="lg" onClick={onRejoin}>
              {end.kind === "duplicate" ? "Use this tab instead" : "Rejoin"}
            </Button>
          ) : null}
          {latest ? (
            <Link
              to="/recap/$sessionId"
              params={{ sessionId: latest.id }}
              className="inline-flex min-h-11 items-center rounded-control bg-raised px-5 text-16 font-medium hover:bg-raised-hover"
            >
              Open meeting page
            </Link>
          ) : null}
          {chatId && end.kind !== "removed" ? (
            <Link
              to="/chat/$conversationId"
              params={{ conversationId: chatId }}
              className="inline-flex min-h-11 items-center rounded-control bg-raised px-5 text-16 font-medium hover:bg-raised-hover"
            >
              Open meeting chat
            </Link>
          ) : null}
          <Link
            to="/"
            className="inline-flex min-h-11 items-center rounded-control bg-raised px-5 text-16 font-medium hover:bg-raised-hover"
          >
            Back to home
          </Link>
        </div>
      </div>
    </main>
  );
}
