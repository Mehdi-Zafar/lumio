import { RoomEvent, Track, VideoPresets, VideoQuality, type LocalVideoTrack, type RemoteTrackPublication, type Room } from "livekit-client";
import { useEffect } from "react";
import { create } from "zustand";
import { useCallUi } from "@/features/call/call-store";
import { backgroundEffectsSupported, setBackground } from "@/features/media/background";
import { loadDevicePrefs } from "@/features/media/device-prefs";
import { toast } from "@/lib/toast";
import { diagnose, type FixId, type Problem, type Situation } from "./diagnose";
import { measure, type Counters } from "./measure";

const EVERY_MS = 4000;
/**
 * While a call starts, the browser is still finding out how fast the network is and reports the camera as
 * limited by it. That is not a problem yet.
 */
const SETTLE_MS = 30_000;
/** The same problem twice running before interrupting anyone about it. */
const PERSIST = 2;
const TOLD_EVERY_MS = 3 * 60 * 1000;

type DoctorState = {
  /** Null until the first measurement. */
  problems: Problem[] | null;
  applied: ReadonlySet<FixId>;
  apply: (fix: FixId) => Promise<void>;
  undo: (fix: FixId) => Promise<void>;
};

let current: Room | null = null;

function cameraTrack(room: Room): LocalVideoTrack | undefined {
  return room.localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
}

const blurOn = (room: Room) => Boolean(cameraTrack(room)?.getProcessor());

function incomingCameras(room: Room): RemoteTrackPublication[] {
  return [...room.remoteParticipants.values()].flatMap((participant) =>
    [...participant.trackPublications.values()].filter((publication) => publication.source === Track.Source.Camera),
  ) as RemoteTrackPublication[];
}

/** Makes one fix, or takes it back. */
async function change(room: Room, fix: FixId, on: boolean): Promise<void> {
  switch (fix) {
    case "smaller-video": {
      const track = cameraTrack(room);
      const deviceId = room.getActiveDevice("videoinput");
      await track?.restartTrack({
        resolution: (on ? VideoPresets.h360 : VideoPresets.h720).resolution,
        ...(deviceId ? { deviceId } : {}),
      });
      return;
    }
    case "camera-off":
      await room.localParticipant.setCameraEnabled(!on);
      return;
    case "receive-less":
      for (const publication of incomingCameras(room)) {
        publication.setVideoQuality(on ? VideoQuality.LOW : VideoQuality.HIGH);
      }
      return;
    case "no-incoming-video":
      for (const publication of incomingCameras(room)) {
        publication.setSubscribed(!on);
      }
      return;
    case "no-blur": {
      const track = cameraTrack(room);
      if (track && backgroundEffectsSupported()) {
        await setBackground(track, on ? "none" : loadDevicePrefs().background);
      }
    }
  }
}

export const useDoctor = create<DoctorState>((set, get) => {
  async function toggle(fix: FixId, on: boolean): Promise<void> {
    if (!current) {
      return;
    }
    try {
      await change(current, fix, on);
      const applied = new Set(get().applied);
      if (on) {
        applied.add(fix);
      } else {
        applied.delete(fix);
      }
      set({ applied });
    } catch {
      toast("That could not be changed.", "warning");
    }
  }
  return {
    problems: null,
    applied: new Set(),
    apply: (fix) => toggle(fix, true),
    undo: (fix) => toggle(fix, false),
  };
});

/** Watches the call's connection, and says when something is wrong with a way to the fix. */
export function useDoctorMonitor(room: Room): void {
  useEffect(() => {
    current = room;
    let counters: Counters | null = null;
    let running = false;
    let stopped = false;
    const streak = new Map<Problem["id"], number>();
    let toldAt = 0;
    const startedAt = Date.now();

    const tick = async () => {
      if (running) {
        return;
      }
      running = true;
      try {
        const reading = await measure(room, counters);
        if (stopped) {
          return;
        }
        counters = reading.counters;
        const situation: Situation = {
          cameraOn: room.localParticipant.isCameraEnabled,
          blurOn: blurOn(room),
          applied: useDoctor.getState().applied,
        };
        const settling = Date.now() - startedAt < SETTLE_MS;
        const problems = diagnose(settling ? { ...reading.sample, limitedBy: null } : reading.sample, situation);
        useDoctor.setState({ problems });
        for (const id of streak.keys()) {
          if (!problems.some((problem) => problem.id === id)) {
            streak.delete(id);
          }
        }
        for (const problem of problems) {
          const count = (streak.get(problem.id) ?? 0) + 1;
          streak.set(problem.id, count);
          // Reconnecting already has its own banner.
          if (problem.id !== "reconnecting" && count === PERSIST && Date.now() - toldAt > TOLD_EVERY_MS && useCallUi.getState().dialog !== "doctor") {
            toldAt = Date.now();
            toast(problem.title, "warning", { label: "See fixes", run: () => useCallUi.getState().setDialog("doctor") });
          }
        }
      } finally {
        running = false;
      }
    };
    // Newly arriving video follows a fix already in force.
    const onPublished = (publication: RemoteTrackPublication) => {
      const { applied } = useDoctor.getState();
      if (publication.source !== Track.Source.Camera) {
        return;
      }
      if (applied.has("no-incoming-video")) {
        publication.setSubscribed(false);
      } else if (applied.has("receive-less")) {
        publication.setVideoQuality(VideoQuality.LOW);
      }
    };
    room.on(RoomEvent.TrackPublished, onPublished);
    const timer = window.setInterval(() => void tick(), EVERY_MS);
    void tick();
    return () => {
      stopped = true;
      current = null;
      window.clearInterval(timer);
      room.off(RoomEvent.TrackPublished, onPublished);
      useDoctor.setState({ problems: null, applied: new Set() });
    };
  }, [room]);
}
