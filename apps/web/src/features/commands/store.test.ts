import { describe, expect, it } from "vitest";
import { searchCommands, type Command } from "./store";

const command = (title: string, group: string, keywords?: string): Command => ({
  id: title,
  title,
  group,
  ...(keywords ? { keywords } : {}),
  run: () => {},
});

describe("command search", () => {
  const commands = [command("Mute microphone", "Call", "audio silence"), command("Grid layout", "Layout"), command("Dark theme", "Appearance")];

  it("matches every word, across title, group and keywords", () => {
    expect(searchCommands(commands, "silence").map((c) => c.title)).toEqual(["Mute microphone"]);
    expect(searchCommands(commands, "layout grid").map((c) => c.title)).toEqual(["Grid layout"]);
    expect(searchCommands(commands, "grid dark")).toEqual([]);
    expect(searchCommands(commands, "  ")).toHaveLength(3);
  });
});
