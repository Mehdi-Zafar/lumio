import type { Room } from "livekit-client";
import { useEffect } from "react";
import { create } from "zustand";
import { usePreferences } from "@/features/preferences/store";
import { toast } from "@/lib/toast";
import { addSample, emptyTotals, shouldNudge, type TalkTotals } from "./logic";

/** The nudge is said at most this often. */
const NUDGE_EVERY_MS = 10 * 60 * 1000;

export const useTalkTime = create<TalkTotals>(() => emptyTotals);

/** Listens to who is speaking in the room the microphone goes to, once a second. */
export function useTalkTimeMeter(voice: Room): void {
  // A new call starts from nothing; moving between rooms keeps the count.
  useEffect(() => () => useTalkTime.setState(emptyTotals, true), []);

  useEffect(() => {
    let nudgedAt = 0;
    const timer = window.setInterval(() => {
      const speakers = voice.activeSpeakers.filter((participant) => !participant.isAgent);
      const me = speakers.some((participant) => participant.identity === voice.localParticipant.identity);
      useTalkTime.setState(addSample(useTalkTime.getState(), { me, speakers: speakers.length }), true);
      const people = [...voice.remoteParticipants.values()].filter((participant) => !participant.isAgent).length + 1;
      if (
        usePreferences.getState().preferences.talkNudge &&
        Date.now() - nudgedAt > NUDGE_EVERY_MS &&
        shouldNudge(useTalkTime.getState().recent, people)
      ) {
        nudgedAt = Date.now();
        toast("Only you see this: you have been doing most of the talking. Others may be waiting for a turn.");
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [voice]);
}
