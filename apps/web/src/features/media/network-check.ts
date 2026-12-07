export type NetworkVerdict = "good" | "fair" | "poor" | "offline";

export type NetworkResult = {
  verdict: NetworkVerdict;
  latencyMs: number;
  downloadMbps: number;
  uploadMbps: number;
  /** Plain-language summary shown on the pre-join screen. */
  message: string;
};

const PROBE_BYTES = 256 * 1024;

async function timed(run: () => Promise<unknown>): Promise<number> {
  const start = performance.now();
  await run();
  return performance.now() - start;
}

function mbps(bytes: number, ms: number): number {
  return (bytes * 8) / (ms / 1000) / 1_000_000;
}

/** Classifies a measurement. Video calls want roughly 1.5 Mbps each way and under ~300 ms round trip. */
export function classifyNetwork(latencyMs: number, downloadMbps: number, uploadMbps: number): Omit<NetworkResult, "latencyMs" | "downloadMbps" | "uploadMbps"> {
  if (latencyMs > 600 || downloadMbps < 0.5 || uploadMbps < 0.3) {
    return {
      verdict: "poor",
      message:
        uploadMbps < 0.3
          ? "Your upload is very slow. Others may not see you; try turning your camera off."
          : "Your connection is weak. Video may freeze; audio should still work.",
    };
  }
  if (latencyMs > 300 || downloadMbps < 1.5 || uploadMbps < 1) {
    return { verdict: "fair", message: "Network check passed with a slower connection. Video may be lower quality." };
  }
  return { verdict: "good", message: "Network check passed" };
}

export async function runNetworkCheck(signal: AbortSignal): Promise<NetworkResult> {
  if (!navigator.onLine) {
    return { verdict: "offline", latencyMs: 0, downloadMbps: 0, uploadMbps: 0, message: "You are offline." };
  }
  const ping = () => fetch("/api/network/ping", { cache: "no-store", signal });
  await ping(); // warm the connection so the next samples measure round trips, not setup
  const samples: number[] = [];
  for (let i = 0; i < 3; i += 1) {
    samples.push(await timed(ping));
  }
  samples.sort((a, b) => a - b);
  const latencyMs = samples[1] ?? samples[0] ?? 0;

  const downloadMs = await timed(async () => {
    const response = await fetch(`/api/network/download?bytes=${PROBE_BYTES}`, { cache: "no-store", signal });
    await response.arrayBuffer();
  });
  const payload = new Uint8Array(PROBE_BYTES);
  crypto.getRandomValues(payload.subarray(0, 65536));
  const uploadMs = await timed(() =>
    fetch("/api/network/upload", {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: payload,
      signal,
    }),
  );

  const downloadMbps = mbps(PROBE_BYTES, Math.max(downloadMs - latencyMs, 1));
  const uploadMbps = mbps(PROBE_BYTES, Math.max(uploadMs - latencyMs, 1));
  return { latencyMs, downloadMbps, uploadMbps, ...classifyNetwork(latencyMs, downloadMbps, uploadMbps) };
}
