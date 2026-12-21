import type { FastifyInstance } from "fastify";
import type * as WebPush from "web-push";
import { generateVAPIDKeys } from "web-push";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TestClient, testServer } from "../test-utils";

type Sent = { endpoint: string; payload: { title: string; body: string; url: string } };
const sent: Sent[] = [];
const gone = new Set<string>();

vi.mock("web-push", async (original) => ({
  ...(await original<typeof WebPush>()),
  sendNotification: async (subscription: { endpoint: string }, payload: string) => {
    if (gone.has(subscription.endpoint)) {
      throw Object.assign(new Error("gone"), { statusCode: 410 });
    }
    sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) as Sent["payload"] });
  },
}));

const keys = { p256dh: "BL7ELU24fJTAlH5Kyl8N6BDCac8u8li_U5PIwG963MOvdYs9s7LSzj8x_7v7RFdLZ9Eap50PiiyF5K0TDAis7t0", auth: "juarI8x__VnHvsOgfeAPHg" };

describe("web push (needs docker compose services)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const vapid = generateVAPIDKeys();
    app = await testServer({ VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey });
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => {
    sent.length = 0;
  });

  async function person(name: string) {
    const client = new TestClient(app);
    const email = await client.signUp(name);
    return { client, email };
  }

  const subscribe = (client: TestClient, endpoint: string) =>
    client.request({ method: "POST", url: "/api/me/push", payload: { endpoint, keys } });

  it("accepts only the browsers' push services, so the server cannot be made to call other addresses", async () => {
    const { client } = await person("Endpoint Checker");
    for (const endpoint of [
      "http://fcm.googleapis.com/x",
      "https://localhost/x",
      "https://169.254.169.254/latest",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evilfcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
    ]) {
      expect((await subscribe(client, endpoint)).statusCode, endpoint).toBe(400);
    }
    expect((await subscribe(client, `https://fcm.googleapis.com/fcm/send/${Date.now()}`)).statusCode).toBe(201);
  });

  it("rings and notifies closed browsers, respects do not disturb and forgets dead subscriptions", async () => {
    const caller = await person("Push Caller");
    const callee = await person("Push Callee");
    const endpoint = `https://updates.push.services.mozilla.com/wpush/${Date.now()}`;
    expect((await subscribe(callee.client, endpoint)).statusCode).toBe(201);

    const dm = await caller.client.request({ method: "POST", url: "/api/dms", payload: { email: callee.email } });
    const { conversationId } = dm.json<{ conversationId: string }>();
    const started = await caller.client.request({ method: "POST", url: "/api/calls", payload: { conversationId } });
    expect(started.statusCode).toBe(201);
    await vi.waitFor(() => expect(sent.map((entry) => entry.payload.title)).toContain("Push Caller is calling"));
    expect(sent[0]?.endpoint).toBe(endpoint);

    await callee.client.request({ method: "PUT", url: "/api/me/status", payload: { status: "dnd" } });
    sent.length = 0;
    const call = started.json<{ call: { id: string } }>().call;
    await caller.client.request({ method: "POST", url: `/api/calls/${call.id}/cancel` });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(sent).toEqual([]);

    await callee.client.request({ method: "PUT", url: "/api/me/status", payload: { status: "auto" } });
    gone.add(endpoint);
    await app.deps.push.send([(await callee.client.request({ url: "/api/auth/get-session" })).json<{ user: { id: string } }>().user.id], {
      title: "Hello",
      body: "",
      url: "/",
      tag: "x",
    }, 60);
    gone.delete(endpoint);
    sent.length = 0;
    const userId = (await callee.client.request({ url: "/api/auth/get-session" })).json<{ user: { id: string } }>().user.id;
    await app.deps.push.send([userId], { title: "Again", body: "", url: "/", tag: "x" }, 60);
    expect(sent).toEqual([]);
  });
});
