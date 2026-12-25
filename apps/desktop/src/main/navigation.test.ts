import { describe, expect, it } from "vitest";
import { classifyNavigation, isAppPage, isSafeExternal, permissionAllowed } from "./navigation";

const server = "https://meet.example.com";

describe("classifyNavigation", () => {
  it("keeps the server and Google sign-in in the app window", () => {
    expect(classifyNavigation("https://meet.example.com/m/kqd-mvwx-pta", server)).toBe("app");
    expect(classifyNavigation("https://accounts.google.com/o/oauth2/v2/auth", server)).toBe("app");
  });

  it("sends web and mail links to the browser", () => {
    expect(classifyNavigation("https://example.org/docs", server)).toBe("external");
    expect(classifyNavigation("mailto:a@example.com", server)).toBe("external");
    // Same host on another port is a different origin.
    expect(classifyNavigation("https://meet.example.com:444/", server)).toBe("external");
  });

  it("blocks everything that could run code or reach files", () => {
    for (const target of ["file:///C:/Windows/win.ini", "javascript:alert(1)", "data:text/html,hi", "lumio://m/x", "not a url", "chrome://gpu"]) {
      expect(classifyNavigation(target, server), target).toBe("blocked");
    }
    // Plain http to the same host is another origin and not a web link worth following either.
    expect(classifyNavigation("http://meet.example.com/", server)).toBe("blocked");
  });
});

describe("isSafeExternal", () => {
  it("only hands https and mail links to the system", () => {
    expect(isSafeExternal("https://example.org")).toBe(true);
    expect(isSafeExternal("mailto:a@example.com")).toBe(true);
    for (const url of ["file:///x", "ms-msdt:/id", "smb://host/share", "http://example.org", "calc.exe", ""]) {
      expect(isSafeExternal(url), url).toBe(false);
    }
  });
});

describe("permissionAllowed", () => {
  it("grants calling permissions to the server only", () => {
    expect(permissionAllowed("media", "https://meet.example.com/m/x", server)).toBe(true);
    expect(permissionAllowed("display-capture", "https://meet.example.com/", server)).toBe(true);
    expect(permissionAllowed("media", "https://evil.example.org/", server)).toBe(false);
    expect(permissionAllowed("geolocation", "https://meet.example.com/", server)).toBe(false);
    expect(permissionAllowed("clipboard-read", "https://meet.example.com/", server)).toBe(false);
  });
});

describe("isAppPage", () => {
  it("recognises the server's pages", () => {
    expect(isAppPage("https://meet.example.com/chat", server)).toBe(true);
    expect(isAppPage("https://accounts.google.com/", server)).toBe(false);
    expect(isAppPage(undefined, server)).toBe(false);
  });
});
