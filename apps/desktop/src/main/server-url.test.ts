import { describe, expect, it } from "vitest";
import { normalizeServerUrl, resolveServerUrl } from "./server-url";

describe("normalizeServerUrl", () => {
  it("accepts a bare host as https and keeps only the origin", () => {
    expect(normalizeServerUrl("meet.example.com")).toBe("https://meet.example.com");
    expect(normalizeServerUrl("  https://meet.example.com/some/path?x=1#y ")).toBe("https://meet.example.com");
    expect(normalizeServerUrl("https://meet.example.com:8443")).toBe("https://meet.example.com:8443");
  });

  it("allows plain http only for this computer", () => {
    expect(normalizeServerUrl("http://localhost:5173")).toBe("http://localhost:5173");
    expect(normalizeServerUrl("localhost:5173")).toBe("http://localhost:5173");
    expect(normalizeServerUrl("http://127.0.0.1:3001")).toBe("http://127.0.0.1:3001");
    expect(normalizeServerUrl("http://meet.example.com")).toBeNull();
  });

  it("refuses what cannot be a server", () => {
    for (const input of ["", "   ", "file:///etc/passwd", "javascript:alert(1)", "ftp://example.com", "https://", "a".repeat(400)]) {
      expect(normalizeServerUrl(input), input).toBeNull();
    }
  });
});

describe("resolveServerUrl", () => {
  it("prefers the environment, then the saved server, then the built-in one", () => {
    expect(resolveServerUrl({ environment: "http://localhost:5173", saved: "https://a.example.com", bundled: "https://b.example.com" })).toBe("http://localhost:5173");
    expect(resolveServerUrl({ environment: undefined, saved: "https://a.example.com", bundled: "https://b.example.com" })).toBe("https://a.example.com");
    expect(resolveServerUrl({ environment: undefined, saved: null, bundled: "https://b.example.com" })).toBe("https://b.example.com");
    expect(resolveServerUrl({ environment: "bad://x", saved: null, bundled: null })).toBeNull();
  });
});
