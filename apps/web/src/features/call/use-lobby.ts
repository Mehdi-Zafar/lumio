import { topics, type WaitingParticipant } from "@lumio/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { useRealtime } from "@/lib/realtime";
import { toast } from "@/lib/toast";
import { useCallInfo } from "./call-context";
import { useCallUi } from "./call-store";

const lobbyKey = (code: string) => ["lobby", code] as const;

/**
 * The waiting list for hosts: pushed over the realtime socket, with a slow poll as a safety net.
 * Announces new arrivals so hosts notice even when the People panel is closed.
 */
export function useLobby(enabled: boolean): WaitingParticipant[] {
  const { code, meetingId } = useCallInfo();
  const queryClient = useQueryClient();
  const setPanel = useCallUi((state) => state.setPanel);
  const known = useRef<Set<string> | null>(null);

  const query = useQuery({
    queryKey: lobbyKey(code),
    queryFn: async () => (await api<{ waiting: WaitingParticipant[] }>(`/meetings/${code}/lobby`)).waiting,
    enabled,
    refetchInterval: 20_000,
  });

  useRealtime(enabled ? topics.meetingHosts(meetingId) : null, (event) => {
    if (event.type === "lobby.updated" && event.meetingId === meetingId) {
      queryClient.setQueryData(lobbyKey(code), event.waiting);
    }
  });

  const waiting = enabled ? (query.data ?? []) : [];

  useEffect(() => {
    if (!enabled || !query.data) {
      return;
    }
    const previous = known.current;
    known.current = new Set(query.data.map((person) => person.userId));
    if (!previous) {
      return;
    }
    const arrived = query.data.filter((person) => !previous.has(person.userId));
    if (arrived.length === 1 && arrived[0]) {
      toast(`${arrived[0].displayName} is waiting to join`, "info", { label: "View", run: () => setPanel("people") });
    } else if (arrived.length > 1) {
      toast(`${arrived.length} people are waiting to join`, "info", { label: "View", run: () => setPanel("people") });
    }
  }, [enabled, query.data, setPanel]);

  return waiting;
}

export async function decideLobby(code: string, userId: string, decision: "admit" | "deny"): Promise<void> {
  await api(`/meetings/${code}/lobby/${encodeURIComponent(userId)}/${decision}`, { method: "POST" });
}

export function useRemoveFromLobbyCache() {
  const queryClient = useQueryClient();
  const { code } = useCallInfo();
  return (userId: string) =>
    queryClient.setQueryData<WaitingParticipant[]>(lobbyKey(code), (old) => old?.filter((person) => person.userId !== userId));
}
