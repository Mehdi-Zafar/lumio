import { z } from "zod";
import { isBackground, type Background } from "./background";

const DevicePrefs = z.object({
  audioDeviceId: z.string().optional(),
  videoDeviceId: z.string().optional(),
  speakerDeviceId: z.string().optional(),
  audioEnabled: z.boolean().default(true),
  videoEnabled: z.boolean().default(true),
  background: z.custom<Background>(isBackground).catch("none").default("none"),
});
export type DevicePrefs = z.infer<typeof DevicePrefs>;

const KEY = "lumio.devices";

export function loadDevicePrefs(): DevicePrefs {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    // Choices saved before there were scenes only said whether to blur.
    const parsed = DevicePrefs.safeParse({ ...stored, background: stored.background ?? (stored.blur === true ? "blur" : "none") });
    return parsed.success ? parsed.data : DevicePrefs.parse({});
  } catch {
    return DevicePrefs.parse({});
  }
}

export function saveDevicePrefs(prefs: DevicePrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Not persisted when storage is unavailable; choices still apply to this call.
  }
}
