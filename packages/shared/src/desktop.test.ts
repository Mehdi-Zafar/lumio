import { describe, expect, it } from "vitest";
import { parseDeepLink } from "./desktop";

describe("parseDeepLink", () => {
  it("opens a meeting, keeping an encrypted meeting's key", () => {
    expect(parseDeepLink("lumio://m/kqd-mvwx-pta")).toBe("/m/kqd-mvwx-pta");
    expect(parseDeepLink("lumio:///m/KQD-MVWX-PTA")).toBe("/m/kqd-mvwx-pta");
    expect(parseDeepLink("lumio://m/kqd-mvwx-pta#key=abc_DEF-123")).toBe("/m/kqd-mvwx-pta#key=abc_DEF-123");
  });

  it("opens a chat and the home page", () => {
    expect(parseDeepLink("lumio://chat/3f2c1b9a-0c5d-4e7a-9b1f-6a8d2c4e5f70")).toBe("/chat/3f2c1b9a-0c5d-4e7a-9b1f-6a8d2c4e5f70");
    expect(parseDeepLink("lumio://home")).toBe("/");
  });

  it("refuses everything else", () => {
    for (const link of [
      "https://example.com/m/kqd-mvwx-pta",
      "lumio://m/not-a-code",
      "lumio://m/kqd-mvwx-pta/extra",
      "lumio://m/kqd-mvwx-pta#other=1",
      "lumio://m/kqd-mvwx-pta#key=<script>",
      "lumio://chat/1",
      "lumio://settings",
      "lumio://m/../../admin",
      "lumio://",
      "not a url",
    ]) {
      expect(parseDeepLink(link), link).toBeNull();
    }
  });
});
