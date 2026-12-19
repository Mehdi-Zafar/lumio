import { isHostRole, MeetingCode, type JoinResponse, type JoinResult, type MeetingSummary, type WaitingResponse } from "@lumio/shared";
import { Spinner } from "@lumio/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { CallEnded } from "@/features/call/CallEnded";
import { CallScreen } from "@/features/call/CallScreen";
import { knownKey } from "@/features/encryption/keys";
import type { CallEnd } from "@/features/call/use-call-room";
import { loadDevicePrefs } from "@/features/media/device-prefs";
import { PreJoin, type JoinChoices } from "@/features/prejoin/PreJoin";
import { WaitingRoom } from "@/features/prejoin/WaitingRoom";
import { api, ApiError } from "@/lib/api";
import { authClient, isGuest } from "@/lib/auth-client";
import { realtime } from "@/lib/realtime";
import { RouteError } from "./__root";

type MeetingSearch = {
  /** Join straight away with saved device choices (answering or placing a call). */
  autojoin?: boolean;
  /** The ringing call this caller placed, for the "Calling…" banner. */
  call?: string;
};

export const Route = createFileRoute("/m/$code")({
  validateSearch: (search: Record<string, unknown>): MeetingSearch => ({
    ...(search.autojoin === true || search.autojoin === "true" || search.autojoin === "1" || search.autojoin === 1 ? { autojoin: true } : {}),
    ...(typeof search.call === "string" && search.call ? { call: search.call } : {}),
  }),
  beforeLoad: ({ params }) => {
    if (!MeetingCode.safeParse(params.code).success) {
      throw notFound();
    }
  },
  component: MeetingPage,
});

type Stage =
  | { kind: "prejoin" }
  | { kind: "waiting"; meeting: WaitingResponse["meeting"]; choices: JoinChoices }
  | { kind: "call"; join: JoinResponse; choices: JoinChoices; attempt: number }
  | { kind: "ended"; end: CallEnd; conversationId: string | null };

const GUEST_NAME_KEY = "lumio.guestName";

function stopTracks(choices: JoinChoices | null | undefined): void {
  choices?.audioTrack?.stop();
  choices?.videoTrack?.stop();
}

function MeetingPage() {
  const { code } = Route.useParams();
  const search = Route.useSearch();
  const session = authClient.useSession();
  const [stage, setStage] = useState<Stage>({ kind: "prejoin" });
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const attempts = useRef(0);
  const askName = !session.data || isGuest(session.data);
  /** Preview tracks owned by this page until the call takes them; stopped if the user walks away. */
  const heldChoices = useRef<JoinChoices | null>(null);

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
        // The realtime socket authenticates with the session cookie, which only exists from now on.
        realtime.restart();
      }
      const response = await api<JoinResult>(`/meetings/${code}/join`, {
        method: "POST",
        body: { displayName: choices.displayName, ...(choices.passcode ? { passcode: choices.passcode } : {}) },
      });
      return { response, choices };
    },
    onSuccess: ({ response, choices }) => {
      setNotice(null);
      if (response.status === "waiting") {
        setStage({ kind: "waiting", meeting: response.meeting, choices });
        return;
      }
      attempts.current += 1;
      heldChoices.current = null;
      setStage({ kind: "call", join: response, choices, attempt: attempts.current });
    },
    onError: (_error, choices) => {
      // The preview tracks were handed over for the call; release them and let the pre-join start fresh ones.
      stopTracks(choices);
      heldChoices.current = null;
      setStage({ kind: "prejoin" });
      setFailedAttempts((count) => count + 1);
    },
  });

  useEffect(() => () => stopTracks(heldChoices.current), []);

  const conversationId = stage.kind === "call" ? stage.join.conversationId : null;
  const onEnd = useCallback((end: CallEnd) => setStage({ kind: "ended", end, conversationId }), [conversationId]);

  // Calls (placing or answering one) skip the pre-join screen and use the saved device choices.
  const [autoJoinStarted, setAutoJoinStarted] = useState(false);
  const canAutoJoin =
    search.autojoin === true && Boolean(session.data) && !askName && summary.isSuccess && !summary.data.settings.encrypted;
  useEffect(() => {
    if (!canAutoJoin || autoJoinStarted) {
      return;
    }
    setAutoJoinStarted(true);
    const prefs = loadDevicePrefs();
    join.mutate({
      displayName: session.data?.user.name ?? "",
      audioEnabled: prefs.audioEnabled,
      videoEnabled: prefs.videoEnabled,
      audioDeviceId: prefs.audioDeviceId,
      videoDeviceId: prefs.videoDeviceId,
      speakerDeviceId: prefs.speakerDeviceId,
      blur: false,
      passcode: undefined,
      // Ringing calls are never encrypted.
      encryptionKey: null,
      audioTrack: undefined,
      videoTrack: undefined,
    });
  }, [canAutoJoin, autoJoinStarted, join, session.data?.user.name]);

  const backToPreJoin = useCallback((message: string | null) => {
    stopTracks(heldChoices.current);
    heldChoices.current = null;
    setNotice(message);
    setStage({ kind: "prejoin" });
  }, []);

  // Signing in as a guest refetches the session; only the very first load shows the loader, so the
  // pre-join form (and what was typed into it) stays mounted.
  if (summary.isPending || (session.isPending && join.isIdle)) {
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
    return <CallScreen key={stage.attempt} join={stage.join} choices={stage.choices} callId={search.call ?? null} onEnd={onEnd} />;
  }
  if (stage.kind === "ended") {
    return (
      <CallEnded
        end={stage.end}
        code={code}
        title={summary.data.title}
        chatId={askName ? null : stage.conversationId}
        onRejoin={() => setStage({ kind: "prejoin" })}
      />
    );
  }
  if (summary.data.cancelled) {
    return (
      <main className="grid min-h-dvh place-items-center pad-screen">
        <div className="flex max-w-sm flex-col items-center gap-4 text-center">
          <h1 className="text-22">This meeting was cancelled</h1>
          <p className="text-muted">{summary.data.hostName} cancelled {summary.data.title}.</p>
          <Link to="/" className="font-medium text-accent-text underline-offset-4 hover:underline">
            Go home
          </Link>
        </div>
      </main>
    );
  }
  if (stage.kind === "waiting") {
    return (
      <WaitingRoom
        code={code}
        meetingId={stage.meeting.id}
        title={stage.meeting.title}
        choices={stage.choices}
        onAdmitted={() => join.mutate(stage.choices)}
        onDenied={() => backToPreJoin("The host did not let you in.")}
        onLost={(message) => backToPreJoin(message)}
        onCancel={() => backToPreJoin(null)}
      />
    );
  }

  if ((canAutoJoin && !autoJoinStarted) || (search.autojoin && join.isPending)) {
    return (
      <main className="grid min-h-dvh place-items-center" role="status">
        <span className="flex items-center gap-3 text-16 text-muted">
          <Spinner /> Joining {summary.data.title}…
        </span>
      </main>
    );
  }

  const error = join.error instanceof ApiError ? join.error : join.error ? new ApiError("internal", join.error.message, 500) : null;
  const passcodeProblem = error?.reason === "passcode_required" || error?.reason === "passcode_wrong";
  const needsPasscode = passcodeProblem || (summary.data.settings.hasPasscode && !isHostRole(summary.data.viewerRole));

  return (
    <PreJoin
      summary={summary.data}
      initialKey={summary.data.settings.encrypted ? knownKey(code) : null}
      askName={askName}
      defaultName={defaultName}
      joining={join.isPending}
      error={passcodeProblem ? null : (error?.message ?? notice)}
      needsPasscode={needsPasscode}
      passcodeError={passcodeProblem ? error?.message : undefined}
      failedAttempts={failedAttempts}
      onJoin={(choices) => {
        if (askName) {
          localStorage.setItem(GUEST_NAME_KEY, choices.displayName);
        }
        heldChoices.current = choices;
        join.mutate(choices);
      }}
    />
  );
}
