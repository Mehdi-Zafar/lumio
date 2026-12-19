/** Turning connection measurements into plain words and fixes. No I/O, so it is easy to test. */

export type Sample = {
  reconnecting: boolean;
  quality: "excellent" | "good" | "poor" | "lost" | "unknown";
  /** Share of what you send that does not arrive, 0 to 1. Null when nothing is being sent. */
  uploadLoss: number | null;
  /** Share of what others send that does not reach you. */
  downloadLoss: number | null;
  /** Video freezes since the last measurement. */
  freezes: number;
  roundTripMs: number | null;
  /** Why the camera is being sent below full quality, if it is. */
  limitedBy: "bandwidth" | "cpu" | null;
};

export type FixId = "smaller-video" | "camera-off" | "receive-less" | "no-incoming-video" | "no-blur";

export type Problem = {
  id: "reconnecting" | "upload" | "download" | "device" | "delay" | "weak";
  title: string;
  detail: string;
  fixes: FixId[];
};

export const FIX_LABELS: Record<FixId, { apply: string; undo: string }> = {
  "smaller-video": { apply: "Send smaller video", undo: "Send full video again" },
  "camera-off": { apply: "Turn my camera off", undo: "Turn my camera on" },
  "receive-less": { apply: "Receive smaller video", undo: "Receive full video again" },
  "no-incoming-video": { apply: "Stop incoming video", undo: "Show others' video again" },
  "no-blur": { apply: "Turn off background blur", undo: "Blur my background again" },
};

const LOSS = 0.05;
const DELAY_MS = 350;

export type Situation = { cameraOn: boolean; blurOn: boolean; applied: ReadonlySet<FixId> };

/** What is wrong, worst first, with the fixes still worth offering. Empty means healthy. */
export function diagnose(sample: Sample, situation: Situation): Problem[] {
  if (sample.reconnecting || sample.quality === "lost") {
    return [
      {
        id: "reconnecting",
        title: "Your connection dropped",
        detail: "Lumio is reconnecting you. If it takes long, check your Wi-Fi or cable.",
        fixes: [],
      },
    ];
  }
  const offer = (fixes: FixId[]) => fixes.filter((fix) => !situation.applied.has(fix));
  const found: Problem[] = [];

  const uploadStruggling = (sample.uploadLoss ?? 0) > LOSS || sample.limitedBy === "bandwidth";
  if (uploadStruggling) {
    found.push({
      id: "upload",
      title: "Your upload is struggling",
      detail: "Others may hear you break up or see you freeze.",
      fixes: offer(situation.cameraOn ? ["smaller-video", "camera-off"] : []),
    });
  }
  if ((sample.downloadLoss ?? 0) > LOSS || sample.freezes >= 2) {
    found.push({
      id: "download",
      title: "Your download is struggling",
      detail: "Voices may break up and video may freeze for you.",
      fixes: offer(["receive-less", "no-incoming-video"]),
    });
  }
  if (sample.limitedBy === "cpu") {
    found.push({
      id: "device",
      title: "This device is working too hard",
      detail: "Your video is being sent at lower quality. Closing other apps and tabs helps.",
      fixes: offer([...(situation.blurOn ? (["no-blur"] as const) : []), ...(situation.cameraOn ? (["smaller-video"] as const) : [])]),
    });
  }
  if ((sample.roundTripMs ?? 0) > DELAY_MS) {
    found.push({
      id: "delay",
      title: "There is a long delay",
      detail: "What you say arrives late, so people may talk over each other. A wired or different network may be faster.",
      fixes: [],
    });
  }
  if (found.length === 0 && sample.quality === "poor") {
    found.push({
      id: "weak",
      title: "Your connection is weak",
      detail: "Audio and video may suffer. Moving closer to your router or closing downloads can help.",
      fixes: offer(["receive-less", ...(situation.cameraOn ? (["smaller-video"] as const) : [])]),
    });
  }
  return found;
}

/** Share of packets lost between two readings of running totals. */
export function lossBetween(before: { lost: number; total: number }, after: { lost: number; total: number }): number | null {
  const total = after.total - before.total;
  // Too few packets to mean anything, or the counters restarted.
  if (total < 20) {
    return null;
  }
  return Math.min(1, Math.max(0, (after.lost - before.lost) / total));
}
