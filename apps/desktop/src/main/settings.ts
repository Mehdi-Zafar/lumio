import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";

/**
 * Keyboard shortcuts that work while another app has focus. Written as Electron accelerators
 * ("CommandOrControl+Shift+M"); edit `settings.json` in the app's data folder to change them.
 */
const DEFAULT_SHORTCUTS = {
  toggleMute: "CommandOrControl+Shift+M",
  toggleCamera: "CommandOrControl+Shift+V",
  showHide: "CommandOrControl+Shift+L",
};

const Shortcuts = z.object({
  toggleMute: z.string().catch(DEFAULT_SHORTCUTS.toggleMute),
  toggleCamera: z.string().catch(DEFAULT_SHORTCUTS.toggleCamera),
  showHide: z.string().catch(DEFAULT_SHORTCUTS.showHide),
});

const Bounds = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().min(320),
  height: z.number().int().min(240),
  maximized: z.boolean().catch(false),
});

/** One bad field never throws the others away: each falls back to its own default. */
export const Settings = z.object({
  serverUrl: z.string().nullable().catch(null),
  closeToTray: z.boolean().catch(true),
  launchAtLogin: z.boolean().catch(false),
  miniWindow: z.boolean().catch(true),
  shortcuts: Shortcuts.catch(DEFAULT_SHORTCUTS),
  bounds: Bounds.nullable().catch(null),
  miniPosition: z.object({ x: z.number().int(), y: z.number().int() }).nullable().catch(null),
});
export type Settings = z.infer<typeof Settings>;

export function parseSettings(raw: unknown): Settings {
  return Settings.parse(typeof raw === "object" && raw !== null ? raw : {});
}

/** Settings kept in one JSON file; every write replaces the file whole, so a crash cannot leave half of it. */
export class SettingsStore {
  private value: Settings;

  constructor(private readonly file: string) {
    let raw: unknown = {};
    try {
      raw = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      // Missing or unreadable: start from the defaults.
    }
    this.value = parseSettings(raw);
  }

  get(): Settings {
    return this.value;
  }

  update(patch: Partial<Settings>): Settings {
    this.value = parseSettings({ ...this.value, ...patch });
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const temporary = `${this.file}.tmp`;
      writeFileSync(temporary, JSON.stringify(this.value, null, 2));
      renameSync(temporary, this.file);
    } catch (error) {
      console.warn("Could not save settings:", error instanceof Error ? error.message : error);
    }
    return this.value;
  }
}
