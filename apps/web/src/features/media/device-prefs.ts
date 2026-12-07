import { z } from "zod";

const DevicePrefs = z.object({
  audioDeviceId: z.string().optional(),
  videoDeviceId: z.string().optional(),
  speakerDeviceId: z.string().optional(),
  audioEnabled: z.boolean().default(true),
  videoEnabled: z.boolean().default(true),
  blur: z.boolean().default(false),
});
export type DevicePrefs = z.infer<typeof DevicePrefs>;

const KEY = "lumio.devices";

export function loadDevicePrefs(): DevicePrefs {
  try {
    const parsed = DevicePrefs.safeParse(JSON.parse(localStorage.getItem(KEY) ?? "{}"));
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
