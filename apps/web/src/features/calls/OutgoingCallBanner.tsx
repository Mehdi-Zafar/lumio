import { useRemoteParticipants, useRoomContext } from "@livekit/components-react";
import type { CallState } from "@lumio/shared";
import { Button, Spinner } from "@lumio/ui";
import { useQuery } from "@tanstack/react-query";
import { PhoneOff, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useRealtime } from "@/lib/realtime";
import { toast } from "@/lib/toast";

const pendingCancels = new Map<string, number>();

function calleeLabel(state: CallState): string {
  const names = state.invitees.map((invitee) => invitee.name.split(/\s+/)[0] ?? invitee.name);
  if (names.length === 1) return names[0] ?? "them";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.length} people`;
}

/**
 * For the caller: "Calling Bilal…" with Cancel until someone joins; "No answer" or "Bilal declined" if nobody
 * does. Leaving before anyone answers cancels the ring, so nobody is rung into an empty call.
 */
export function OutgoingCallBanner({ callId }: { callId: string }) {
  const room = useRoomContext();
  // The transcription agent joining is not someone answering.
  const remote = useRemoteParticipants().filter((participant) => !participant.isAgent);
  const [state, setState] = useState<CallState | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const answered = remote.length > 0;
  const latest = useRef({ state, answered });
  latest.current = { state, answered };

  const initial = useQuery({
    queryKey: ["call", callId],
    queryFn: async () => (await api<{ call: CallState | null }>(`/calls/${callId}`)).call,
  });
  useEffect(() => {
    if (initial.data) {
      setState((current) => current ?? initial.data);
    }
  }, [initial.data]);

  useRealtime(null, (event) => {
    if (event.type !== "call.updated" || event.call.id !== callId) {
      return;
    }
    const previous = latest.current.state;
    for (const invitee of event.call.invitees) {
      const before = previous?.invitees.find((entry) => entry.id === invitee.id);
      if (invitee.state === "declined" && before?.state !== "declined" && event.call.invitees.length > 1) {
        toast(`${invitee.name} declined`, "info");
      }
    }
    latest.current = { ...latest.current, state: event.call };
    setState(event.call);
  });

  // Hanging up before anyone answered stops the ring for everyone. The cancel is deferred a tick so React
  // StrictMode's mount, unmount, mount cycle in development does not cancel a call that just started.
  useEffect(() => {
    window.clearTimeout(pendingCancels.get(callId));
    return () => {
      const { state: last, answered: wasAnswered } = latest.current;
      if (!wasAnswered && (last === null || last.status === "ringing")) {
        pendingCancels.set(
          callId,
          window.setTimeout(() => void api(`/calls/${callId}/cancel`, { method: "POST" }).catch(() => undefined), 0),
        );
      }
    };
  }, [callId]);

  if (!state || answered || dismissed) {
    return null;
  }
  const ringing = state.status === "ringing";
  const declined = state.invitees.length === 1 && state.invitees[0]?.state === "declined";
  return (
    <div role="status" data-testid="outgoing-call" className="lumio-fade flex flex-wrap items-center justify-center gap-3 rounded-card border border-accent bg-surface px-4 py-2.5 text-14">
      {ringing ? (
        <>
          <Spinner className="text-accent-text" />
          <span>Calling {calleeLabel(state)}…</span>
          <Button
            size="sm"
            variant="danger"
            icon={<PhoneOff aria-hidden className="size-4" />}
            onClick={() => {
              void api(`/calls/${callId}/cancel`, { method: "POST" })
                .catch(() => undefined)
                .finally(() => void room.disconnect());
            }}
          >
            Cancel
          </Button>
        </>
      ) : state.status === "missed" || state.status === "cancelled" ? (
        <>
          <span>{declined ? `${state.invitees[0]?.name ?? "They"} declined` : "No answer"}</span>
          <Button size="sm" variant="danger" onClick={() => void room.disconnect()}>
            Leave
          </Button>
          <Button size="sm" variant="ghost" aria-label="Dismiss" icon={<X aria-hidden className="size-4" />} onClick={() => setDismissed(true)} />
        </>
      ) : (
        <span>Waiting for {calleeLabel(state)} to join…</span>
      )}
    </div>
  );
}
