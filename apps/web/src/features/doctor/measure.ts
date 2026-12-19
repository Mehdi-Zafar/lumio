import { ConnectionQuality, ConnectionState, Track, type Room } from "livekit-client";
import { lossBetween, type Sample } from "./diagnose";

type Totals = { lost: number; total: number };
export type Counters = { download: Totals; freezes: number };

const QUALITY: Record<ConnectionQuality, Sample["quality"]> = {
  [ConnectionQuality.Excellent]: "excellent",
  [ConnectionQuality.Good]: "good",
  [ConnectionQuality.Poor]: "poor",
  [ConnectionQuality.Lost]: "lost",
  [ConnectionQuality.Unknown]: "unknown",
};

type Stats = Record<string, unknown> & { type: string };

async function statsOf(track: Track | undefined): Promise<Stats[]> {
  const report = await track?.getRTCStatsReport().catch(() => undefined);
  const list: Stats[] = [];
  report?.forEach((entry) => list.push(entry as Stats));
  return list;
}

const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** Reads the browser's WebRTC statistics for this call. Download figures need two readings to compare. */
export async function measure(room: Room, previous: Counters | null): Promise<{ sample: Sample; counters: Counters }> {
  const local = [...room.localParticipant.trackPublications.values()].filter((publication) => publication.track && !publication.isMuted);
  const losses: number[] = [];
  const roundTrips: number[] = [];
  let limitedBy: Sample["limitedBy"] = null;
  for (const publication of local) {
    for (const stat of await statsOf(publication.track)) {
      if (stat.type === "remote-inbound-rtp") {
        const loss = num(stat.fractionLost);
        const delay = num(stat.roundTripTime);
        if (loss !== null) losses.push(loss);
        if (delay !== null) roundTrips.push(delay * 1000);
      }
      if (stat.type === "outbound-rtp" && publication.source === Track.Source.Camera) {
        if (stat.qualityLimitationReason === "bandwidth" || stat.qualityLimitationReason === "cpu") {
          limitedBy = stat.qualityLimitationReason;
        }
      }
    }
  }

  const download: Totals = { lost: 0, total: 0 };
  let freezes = 0;
  for (const participant of room.remoteParticipants.values()) {
    for (const publication of participant.trackPublications.values()) {
      for (const stat of await statsOf(publication.track)) {
        if (stat.type !== "inbound-rtp") {
          continue;
        }
        const lost = Math.max(0, num(stat.packetsLost) ?? 0);
        download.lost += lost;
        download.total += lost + (num(stat.packetsReceived) ?? 0);
        freezes += num(stat.freezeCount) ?? 0;
      }
    }
  }

  return {
    sample: {
      reconnecting: room.state === ConnectionState.Reconnecting || room.state === ConnectionState.SignalReconnecting,
      quality: QUALITY[room.localParticipant.connectionQuality] ?? "unknown",
      uploadLoss: losses.length > 0 ? Math.max(...losses) : null,
      downloadLoss: previous ? lossBetween(previous.download, download) : null,
      freezes: previous ? Math.max(0, freezes - previous.freezes) : 0,
      roundTripMs: roundTrips.length > 0 ? Math.max(...roundTrips) : null,
      limitedBy,
    },
    counters: { download, freezes },
  };
}
