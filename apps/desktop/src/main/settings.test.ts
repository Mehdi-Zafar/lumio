import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseSettings, SettingsStore } from "./settings";

describe("settings", () => {
  it("starts from defaults and keeps what is valid when one field is wrong", () => {
    expect(parseSettings({}).closeToTray).toBe(true);
    const parsed = parseSettings({ closeToTray: "yes", launchAtLogin: true, shortcuts: { toggleMute: "Ctrl+1", toggleCamera: 4 } });
    expect(parsed.closeToTray).toBe(true);
    expect(parsed.launchAtLogin).toBe(true);
    expect(parsed.shortcuts.toggleMute).toBe("Ctrl+1");
    expect(parsed.shortcuts.toggleCamera).toBe("CommandOrControl+Shift+V");
  });

  it("survives a corrupt file and writes changes whole", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumio-settings-"));
    const file = join(dir, "settings.json");
    writeFileSync(file, "{ not json");
    const store = new SettingsStore(file);
    expect(store.get().serverUrl).toBeNull();
    store.update({ serverUrl: "https://meet.example.com", miniWindow: false });
    const saved = JSON.parse(readFileSync(file, "utf8")) as { serverUrl: string; miniWindow: boolean };
    expect(saved).toMatchObject({ serverUrl: "https://meet.example.com", miniWindow: false });
    expect(new SettingsStore(file).get().miniWindow).toBe(false);
  });
});
