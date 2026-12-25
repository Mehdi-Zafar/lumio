import { request as httpsRequest } from "node:https";
import { expect, test, type Page } from "@playwright/test";
import { expectVideoFlowing, hostNewMeeting, joinFromPreJoin, signUp, tile } from "./helpers";

/** Checks of an installed server (deploy/), which the development servers cannot answer. See docs/deployment.md. */
const origin = process.env.E2E_BASE_URL ?? "";
test.skip(!origin.startsWith("https://"), "needs E2E_BASE_URL to point at an installed server");
const { hostname } = new URL(origin || "https://unused.test");

type Tracked = Window & { peers: RTCPeerConnection[]; blocked: string[] };

/** Leaves the browser nothing but TURN over TLS, as on a network that only allows HTTPS. */
async function onlyTurnOverTls(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const tracked = window as unknown as Tracked;
    tracked.peers = [];
    const Original = window.RTCPeerConnection;
    const restrict = (config: RTCConfiguration = {}): RTCConfiguration => {
      const servers = (config.iceServers ?? [])
        .map((server) => ({ ...server, urls: [server.urls].flat().filter((url) => url.startsWith("turns:")) }))
        .filter((server) => server.urls.length > 0);
      return { ...config, iceServers: servers, iceTransportPolicy: "relay" };
    };
    window.RTCPeerConnection = class extends Original {
      constructor(config?: RTCConfiguration) {
        super(restrict(config));
        tracked.peers.push(this);
      }
      // LiveKit sets the servers again once it has joined.
      override setConfiguration(config?: RTCConfiguration): void {
        super.setConfiguration(restrict(config));
      }
    };
  });
}

/** How the browser reaches the relay on each connection that carries media: "tls", or "none" for a direct one. */
async function routes(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const found: string[] = [];
    for (const peer of (window as unknown as Tracked).peers) {
      const stats = [...(await peer.getStats()).values()];
      for (const pair of stats.filter((entry) => entry.type === "candidate-pair" && entry.nominated && entry.state === "succeeded")) {
        const local = stats.find((entry) => entry.id === pair.localCandidateId);
        found.push(local?.relayProtocol ?? "none");
      }
    }
    return found;
  });
}

test("a call works when only port 443 is open", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const context = await browser.newContext();
  const other = await context.newPage();
  await onlyTurnOverTls(page);
  await onlyTurnOverTls(other);
  const code = await hostNewMeeting(page, "Sara Ahmed");
  await joinFromPreJoin(page);
  await signUp(other, "Omar Khan");
  await other.goto(`/m/${code}`);
  await joinFromPreJoin(other);
  await expect(tile(page, "Omar Khan")).toBeVisible();
  await expectVideoFlowing(page, "Omar Khan");
  await expectVideoFlowing(other, "Sara Ahmed");
  for (const person of [page, other]) {
    const used = await routes(person);
    expect(used.length).toBeGreaterThan(0);
    expect(new Set(used)).toEqual(new Set(["tls"]));
  }
  await context.close();
});

test("the content security policy blocks nothing the app needs", async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    const tracked = window as unknown as Tracked;
    tracked.blocked = [];
    document.addEventListener("securitypolicyviolation", (event) => tracked.blocked.push(`${event.effectiveDirective} ${event.blockedURI}`));
  });
  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain("default-src 'none'");
  // The whiteboard names a public CDN as the fallback for its fonts. Refusing that one is intended (D65).
  const cdnFont = "font-src https://esm.sh/";
  const reports = () => page.evaluate(() => (window as unknown as Tracked).blocked);
  const blocked = async () => (await reports()).filter((entry) => !entry.startsWith(cdnFont));
  expect(await blocked()).toEqual([]);
  await hostNewMeeting(page, "Sara Ahmed");
  await joinFromPreJoin(page);
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search commands" }).fill("open the whiteboard");
  await page.keyboard.press("Enter");
  await expect(page.locator("canvas").first()).toBeVisible();
  // The copies this server has are what the whiteboard uses instead.
  const fonts = (await reports()).filter((entry) => entry.startsWith(cdnFont)).map((entry) => entry.split("/fonts/")[1] ?? "");
  expect(fonts.length).toBeGreaterThan(0);
  const types = await page.evaluate(
    (paths) => Promise.all(paths.map(async (path) => (await fetch(`/excalidraw/fonts/${path}`, { method: "HEAD" })).headers.get("content-type"))),
    [...new Set(fonts)],
  );
  expect(new Set(types)).toEqual(new Set(["font/woff2"]));
  expect(await blocked()).toEqual([]);
});

/** Plain request without a browser. Windows does not resolve *.localhost names, which a local trial uses. */
function status(url: string, method = "GET"): Promise<number> {
  const { hostname: name, pathname, port } = new URL(url);
  return new Promise((resolve, reject) => {
    const outgoing = httpsRequest({
      host: name.endsWith(".localhost") ? "127.0.0.1" : name,
      servername: name,
      headers: { host: name },
      port: port || 443,
      path: pathname,
      method,
      timeout: 10_000,
      rejectUnauthorized: process.env.E2E_IGNORE_HTTPS_ERRORS !== "true",
    });
    outgoing.on("response", (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    outgoing.on("timeout", () => outgoing.destroy(new Error(`${url} did not answer`)));
    outgoing.on("error", reject);
    outgoing.end();
  });
}

test("only the public parts answer", async () => {
  expect(await status(`${origin}/api/health`)).toBe(200);
  // The API answers for its own addresses, not the web page.
  expect(await status(`${origin}/api/no-such-thing`)).toBe(404);
  expect(await status(`${origin}/api/livekit/webhook`, "POST")).toBe(404);
  expect(await status(`${origin}/api/internal/anything`, "POST")).toBe(404);
  expect(await status(`${origin}/assets/missing.js`)).toBe(404);
  expect(await status(`https://rtc.${hostname}/twirp/livekit.RoomService/ListRooms`, "POST")).toBe(404);
  expect(await status(`https://files.${hostname}/lumio/anything`, "PUT")).toBe(405);
  // Storage answers, but only signed links are let in.
  expect(await status(`https://files.${hostname}/lumio/anything`)).toBe(403);
  // Signalling is reachable, and wants a token.
  expect(await status(`https://rtc.${hostname}/rtc/validate`)).toBe(401);
});
