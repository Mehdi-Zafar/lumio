import { useDataChannel } from "@livekit/components-react";
import { ActivityNotice, DATA_TOPICS, type Activities } from "@lumio/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useCallInfo } from "@/features/call/call-context";
import { useCallUi } from "@/features/call/call-store";
import { api, ApiError } from "@/lib/api";
import { announce } from "@/lib/announce";
import { toast } from "@/lib/toast";

const decoder = new TextDecoder();

export type ActivitiesData = Activities & {
  /** Server time minus this device's time, so every screen shows the same countdown. */
  clockOffset: number;
};

/** Polls, questions and the agenda of the running session. */
export function useActivities() {
  const { code, meetingId } = useCallInfo();
  return useQuery({
    queryKey: ["activities", meetingId],
    queryFn: async (): Promise<ActivitiesData> => {
      const data = await api<Activities>(`/meetings/${code}/activities`);
      return { ...data, clockOffset: new Date(data.serverTime).getTime() - Date.now() };
    },
    // Another call of the same meeting is another session, so nothing is kept after leaving.
    gcTime: 0,
    retry: 5,
    retryDelay: 1000,
    // A safety net in case a notice is missed while reconnecting.
    refetchInterval: 20_000,
  });
}

/** Runs a change and reports failure the same way everywhere. */
export function useActivityAction() {
  const { code, meetingId } = useCallInfo();
  const queryClient = useQueryClient();
  return async (path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown): Promise<boolean> => {
    try {
      await api(`/meetings/${code}${path}`, { method, ...(body === undefined ? {} : { body }) });
      await queryClient.invalidateQueries({ queryKey: ["activities", meetingId] });
      return true;
    } catch (error) {
      toast(error instanceof ApiError ? error.message : "That did not work. Try again.", "warning");
      return false;
    }
  };
}

export type HuddleInvite = { huddleId: string; fromName: string };

/**
 * Listens for the server's notices: refreshes what changed, announces new polls and returns any pending huddle
 * invitation. Mount once per call, in the main room.
 */
export function useActivityNotices(onHuddleDeclined: () => void) {
  const { meetingId } = useCallInfo();
  const queryClient = useQueryClient();
  const [invite, setInvite] = useState<HuddleInvite | null>(null);

  useDataChannel(DATA_TOPICS.activity, (message) => {
    // Only the server sends these; anything with a sender came from a browser.
    if (message.from) {
      return;
    }
    let notice: ActivityNotice;
    try {
      const parsed = ActivityNotice.safeParse(JSON.parse(decoder.decode(message.payload)));
      if (!parsed.success) {
        return;
      }
      notice = parsed.data;
    } catch {
      return;
    }
    switch (notice.kind) {
      case "changed":
        void queryClient.invalidateQueries({ queryKey: ["activities", meetingId] });
        return;
      case "suggested": {
        void queryClient.invalidateQueries({ queryKey: ["activities", meetingId] });
        const ui = useCallUi.getState();
        if (ui.panel !== "outcomes" && ui.floating !== "outcomes") {
          const what = notice.count === 1 ? "a decision or task" : `${notice.count} decisions or tasks`;
          toast(`The assistant noticed ${what}`, "info", { label: "Review", run: () => useCallUi.getState().setPanel("outcomes") });
        }
        return;
      }
      case "poll-opened":
        if (useCallUi.getState().panel !== "activities" && useCallUi.getState().floating !== "activities") {
          toast(`New poll: ${notice.question}`, "info", { label: "Vote", run: () => useCallUi.getState().setPanel("activities") });
        }
        return;
      case "huddle-invite":
        setInvite({ huddleId: notice.huddleId, fromName: notice.fromName });
        announce(`${notice.fromName} invites you to a private huddle`);
        return;
      case "huddle-declined":
        toast(`${notice.name} declined the huddle`, "info");
        onHuddleDeclined();
        return;
    }
  });

  return { invite, clearInvite: () => setInvite(null) };
}

/** The current time, updated every second, for timers. */
export function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) {
      return;
    }
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  return now;
}
