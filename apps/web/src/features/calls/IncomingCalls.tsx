import type { CallState, IncomingCall } from "@lumio/shared";
import { Avatar, Button, tileColorClass } from "@lumio/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Phone, PhoneOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { usePresenceStore } from "@/features/presence/presence-store";
import { announce } from "@/lib/announce";
import { api, ApiError } from "@/lib/api";
import { useRealtime } from "@/lib/realtime";
import { toast } from "@/lib/toast";
import { platform } from "@/platform";
import { startRingtone, stopRingtone } from "./ringtone";

function stillRingingFor(state: CallState, me: string): boolean {
  const mine = state.invitees.find((invitee) => invitee.id === me);
  return mine?.state === "ringing" && (state.status === "ringing" || state.status === "active");
}

/**
 * Rings for incoming calls on every screen: a card with Accept and Decline, a soft ringtone (not when
 * busy), and a system notification while the app is in the background. Rings stop on every tab once the
 * call is answered, declined, cancelled or times out.
 */
export function IncomingCalls({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const [calls, setCalls] = useState<IncomingCall[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const dnd = usePresenceStore((state) => state.byUser[userId]?.status === "dnd");
  // Every call seen ringing here, kept after the card goes (local expiry can beat the server's update),
  // so the socket handler can name the caller of a missed call. Toasts stay out of state updaters.
  const seen = useRef(new Map<string, IncomingCall>());

  // Calls that were already ringing when this page loaded (reload, second tab).
  const initial = useQuery({
    queryKey: ["calls", "incoming"],
    queryFn: async () => (await api<{ calls: IncomingCall[] }>("/calls/incoming")).calls,
    staleTime: 0,
  });
  useEffect(() => {
    if (initial.data) {
      for (const entry of initial.data) {
        seen.current.set(entry.id, entry);
      }
      setCalls((current) => [...current, ...initial.data.filter((entry) => !current.some((item) => item.id === entry.id))]);
    }
  }, [initial.data]);

  useRealtime(null, (event) => {
    if (event.type === "call.ringing") {
      seen.current.set(event.call.id, event.call);
      setCalls((current) => (current.some((entry) => entry.id === event.call.id) ? current : [...current, event.call]));
      announce(`${event.call.caller.name} is calling`);
      if (document.visibilityState === "hidden") {
        platform().notify({
          title: "Incoming call",
          body: event.call.conversationKind === "channel" ? `${event.call.caller.name} is calling ${event.call.title}` : `${event.call.caller.name} is calling you`,
          tag: `call-${event.call.id}`,
          requireInteraction: true,
        });
      }
      return;
    }
    if (event.type === "call.updated" && !stillRingingFor(event.call, userId)) {
      const ended = seen.current.get(event.call.id);
      seen.current.delete(event.call.id);
      const mine = event.call.invitees.find((invitee) => invitee.id === userId);
      if (ended && mine?.state === "missed") {
        toast(`Missed call from ${ended.caller.name}`, "info");
      }
      setCalls((current) => current.filter((entry) => entry.id !== event.call.id));
    }
  });

  // Drop rings that ran out locally too, in case the update is missed.
  useEffect(() => {
    if (calls.length === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setCalls((current) => current.filter((entry) => new Date(entry.ringsUntil).getTime() > Date.now() - 2000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [calls.length]);

  const audible = calls.some((entry) => !entry.silent) && !dnd;
  useEffect(() => {
    if (audible) {
      startRingtone();
      return () => stopRingtone();
    }
    return undefined;
  }, [audible]);

  async function respond(call: IncomingCall, decision: "accept" | "decline") {
    setBusy(call.id);
    try {
      await api(`/calls/${call.id}/${decision}`, { method: "POST" });
      setCalls((current) => current.filter((entry) => entry.id !== call.id));
      if (decision === "accept") {
        void navigate({ to: "/m/$code", params: { code: call.meetingCode }, search: { autojoin: true } });
      }
    } catch (error) {
      setCalls((current) => current.filter((entry) => entry.id !== call.id));
      toast(error instanceof ApiError ? error.message : "That call is no longer available.", "warning");
    } finally {
      setBusy(null);
    }
  }

  if (calls.length === 0) {
    return null;
  }
  return (
    <div className="fixed inset-x-3 bottom-3 z-[60] flex flex-col gap-3 pb-[env(safe-area-inset-bottom)] sm:inset-x-auto sm:bottom-auto sm:right-5 sm:top-5 sm:w-[360px]">
      {calls.map((call) => (
        <section
          key={call.id}
          role="alertdialog"
          aria-labelledby={`call-${call.id}-title`}
          aria-describedby={`call-${call.id}-desc`}
          data-testid="incoming-call"
          className="lumio-pop flex flex-col gap-4 rounded-panel border border-accent bg-surface p-4 shadow-float"
        >
          <div className="flex items-center gap-3">
            <Avatar name={call.caller.name} size="lg" className={`${tileColorClass(call.caller.id)} speaker-glow`} />
            <div className="min-w-0">
              <h2 id={`call-${call.id}-title`} className="truncate font-display text-18 font-semibold">
                {call.caller.name}
              </h2>
              <p id={`call-${call.id}-desc`} className="truncate text-14 text-muted">
                {call.conversationKind === "channel" ? `is calling ${call.title}` : "is calling you"}
                {call.silent ? " · silent" : ""}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="danger" size="lg" icon={<PhoneOff aria-hidden className="size-5" />} disabled={busy === call.id} onClick={() => void respond(call, "decline")}>
              Decline
            </Button>
            <Button
              size="lg"
              icon={<Phone aria-hidden className="size-5" />}
              loading={busy === call.id}
              className="bg-teal text-bg hover:brightness-110"
              onClick={() => void respond(call, "accept")}
            >
              Accept
            </Button>
          </div>
        </section>
      ))}
    </div>
  );
}
