import { Avatar, Button, cn, Spinner, tileColorClass } from "@lumio/ui";
import { useEffect, useRef } from "react";
import { VideoPreview } from "@/features/media/VideoPreview";
import { api, ApiError } from "@/lib/api";
import { useRealtime } from "@/lib/realtime";
import type { JoinChoices } from "./PreJoin";

const HEARTBEAT_MS = 10_000;

type Props = {
  code: string;
  meetingId: string;
  title: string;
  choices: JoinChoices;
  onAdmitted: () => void;
  onDenied: () => void;
  /** The waiting entry is gone (e.g. it expired); the user has to ask again. */
  onLost: (message: string) => void;
  onCancel: () => void;
};

/**
 * Shown while a host decides. Admission arrives over the realtime socket; a heartbeat keeps the entry fresh
 * on the host's list and doubles as a fallback in case the socket message is missed.
 */
export function WaitingRoom({ code, meetingId, title, choices, onAdmitted, onDenied, onLost, onCancel }: Props) {
  const settled = useRef(false);
  const handlers = useRef({ onAdmitted, onDenied, onLost });
  handlers.current = { onAdmitted, onDenied, onLost };

  const settle = (run: () => void) => {
    if (!settled.current) {
      settled.current = true;
      run();
    }
  };

  useRealtime(null, (event) => {
    if (event.type === "lobby.admitted" && event.meetingId === meetingId) {
      settle(() => handlers.current.onAdmitted());
    } else if (event.type === "lobby.denied" && event.meetingId === meetingId) {
      settle(() => handlers.current.onDenied());
    }
  });

  useEffect(() => {
    const beat = async () => {
      try {
        const result = await api<{ admitted: boolean }>(`/meetings/${code}/lobby/heartbeat`, {
          method: "POST",
          body: { displayName: choices.displayName },
        });
        if (result.admitted) {
          settle(() => handlers.current.onAdmitted());
        }
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
          settle(() => handlers.current.onLost(error.message));
        }
      }
    };
    const timer = window.setInterval(() => void beat(), HEARTBEAT_MS);
    return () => window.clearInterval(timer);
  }, [code, choices.displayName]);

  function cancel() {
    settled.current = true;
    void api(`/meetings/${code}/lobby/me`, { method: "DELETE" }).catch(() => undefined);
    onCancel();
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col items-center justify-center gap-6 pad-screen py-10 text-center">
      <div className={cn("relative grid aspect-video w-full place-items-center overflow-hidden rounded-tile", tileColorClass("self-preview-3"))}>
        {choices.videoTrack && choices.videoEnabled ? (
          <VideoPreview track={choices.videoTrack} className="size-full object-cover" />
        ) : (
          <Avatar name={choices.displayName} label="You" size="xl" className="size-28" />
        )}
      </div>
      <div className="flex flex-col gap-2" role="status" aria-live="polite">
        <h1 className="flex items-center justify-center gap-3 font-display text-22 font-semibold">
          <Spinner /> Waiting for the host to let you in
        </h1>
        <p className="text-16 text-muted">You asked to join {title}. You will join as soon as someone admits you.</p>
      </div>
      <Button variant="ghost" onClick={cancel}>
        Cancel
      </Button>
    </main>
  );
}
