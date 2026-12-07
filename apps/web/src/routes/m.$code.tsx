import { MeetingCode, type JoinResponse, type MeetingSummary } from "@lumio/shared";
import { Spinner } from "@lumio/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { CallEnded } from "@/features/call/CallEnded";
import { CallScreen } from "@/features/call/CallScreen";
import type { CallEnd } from "@/features/call/use-call-room";
import { PreJoin, type JoinChoices } from "@/features/prejoin/PreJoin";
import { api, ApiError } from "@/lib/api";
import { authClient, isGuest } from "@/lib/auth-client";
import { RouteError } from "./__root";

export const Route = createFileRoute("/m/$code")({
  beforeLoad: ({ params }) => {
    if (!MeetingCode.safeParse(params.code).success) {
      throw notFound();
    }
  },
  component: MeetingPage,
});

type Stage =
  | { kind: "prejoin" }
  | { kind: "call"; join: JoinResponse; choices: JoinChoices; attempt: number }
  | { kind: "ended"; end: CallEnd };

const GUEST_NAME_KEY = "lumio.guestName";

function MeetingPage() {
  const { code } = Route.useParams();
  const session = authClient.useSession();
  const [stage, setStage] = useState<Stage>({ kind: "prejoin" });
  const attempts = useRef(0);
  const askName = !session.data || isGuest(session.data);
  const pendingChoices = useRef<JoinChoices | null>(null);

  const summary = useQuery({
    queryKey: ["meeting", code],
    queryFn: () => api<MeetingSummary>(`/meetings/${code}`),
    refetchInterval: stage.kind === "prejoin" ? 10_000 : false,
    retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
  });

  const join = useMutation({
    mutationFn: async (choices: JoinChoices) => {
      if (!session.data) {
        const result = await authClient.signIn.anonymous();
        if (result.error) {
          throw new ApiError("unauthorized", result.error.message ?? "Could not join as a guest.", 401);
        }
      }
      const response = await api<JoinResponse>(`/meetings/${code}/join`, {
        method: "POST",
        body: { displayName: choices.displayName },
      });
      return { response, choices };
    },
    onSuccess: ({ response, choices }) => {
      if (askName) {
        localStorage.setItem(GUEST_NAME_KEY, choices.displayName);
      }
      attempts.current += 1;
      pendingChoices.current = null;
      setStage({ kind: "call", join: response, choices, attempt: attempts.current });
    },
  });

  // Preview tracks belong to this page until the call takes them; stop them if the user walks away.
  useEffect(
    () => () => {
      pendingChoices.current?.audioTrack?.stop();
      pendingChoices.current?.videoTrack?.stop();
    },
    [],
  );

  const onEnd = useCallback((end: CallEnd) => setStage({ kind: "ended", end }), []);

  if (summary.isPending || session.isPending) {
    return (
      <main className="grid min-h-dvh place-items-center" role="status">
        <span className="flex items-center gap-3 text-16 text-muted">
          <Spinner /> Loading meeting…
        </span>
      </main>
    );
  }
  if (summary.isError) {
    const message = summary.error instanceof ApiError ? summary.error.message : "We could not load this meeting.";
    return <RouteError message={message} onRetry={() => void summary.refetch()} />;
  }

  const defaultName = askName ? (localStorage.getItem(GUEST_NAME_KEY) ?? "") : (session.data?.user.name ?? "");

  if (stage.kind === "call") {
    return <CallScreen key={stage.attempt} join={stage.join} choices={stage.choices} onEnd={onEnd} />;
  }
  if (stage.kind === "ended") {
    return <CallEnded end={stage.end} title={summary.data.title} onRejoin={() => setStage({ kind: "prejoin" })} />;
  }
  return (
    <PreJoin
      summary={summary.data}
      askName={askName}
      defaultName={defaultName}
      joining={join.isPending}
      error={join.error instanceof Error ? join.error.message : null}
      onJoin={(choices) => {
        pendingChoices.current = choices;
        join.mutate(choices);
      }}
    />
  );
}
