import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import type { Activities, CatchUp, Recap } from "@lumio/shared";
import type { FastifyInstance } from "fastify";
import { AccessToken, ParticipantInfo } from "livekit-server-sdk";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TestClient, testServer } from "../test-utils";

/** Every prompt the stand-in model was given. */
const prompts: Array<{ name: string; text: string; effort: unknown }> = [];

/** A stand-in for the model: fixed answers that cite the first lines it is shown. */
function fakeModel(): Server {
  return createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += String(chunk)));
    request.on("end", () => {
      const input = JSON.parse(body) as {
        messages: Array<{ content: string }>;
        response_format: { json_schema: { name: string } };
        reasoning_effort?: string;
      };
      const name = input.response_format.json_schema.name;
      const text = input.messages[1]?.content ?? "";
      prompts.push({ name, text, effort: input.reasoning_effort });
      const first = Number(/^\[(\d+)\]/m.exec(text)?.[1] ?? 1);
      const replies: Record<string, unknown> = {
        outcomes: {
          items: [
            { kind: "decision", text: "Move the launch to the fifteenth of January", owner: "", line: first },
            { kind: "task", text: "Rewrite the sign-up screen", owner: "Bilal Khan", line: first + 1 },
          ],
        },
        catch_up: { points: [{ line: first, text: "The launch moved." }, { line: 999, text: "Invented." }] },
        summary: { overview: "They planned the launch.", points: [{ line: first, text: "The launch moved." }] },
      };
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(replies[name]) } }] }));
    });
  });
}

const connected = new Map<string, ParticipantInfo>();
const roomRuns = new Map<string, string>();

function standInForLiveKit(app: FastifyInstance) {
  const { livekit } = app.deps;
  vi.spyOn(livekit, "findParticipant").mockImplementation(async (room, identity) => connected.get(`${room}|${identity}`) ?? null);
  vi.spyOn(livekit, "participants").mockImplementation(async (room) =>
    [...connected].filter(([key]) => key.startsWith(`${room}|`)).map(([, info]) => info),
  );
  vi.spyOn(livekit, "roomSid").mockImplementation(async (room) => {
    const sid = roomRuns.get(room) ?? `RM_${randomUUID()}`;
    roomRuns.set(room, sid);
    return sid;
  });
  vi.spyOn(livekit, "notify").mockResolvedValue(undefined);
  vi.spyOn(livekit, "setRoomMetadata").mockResolvedValue(undefined);
  vi.spyOn(livekit, "dispatchAgent").mockResolvedValue(undefined);
  vi.spyOn(livekit, "agentMissing").mockResolvedValue(false);
}

type Person = { client: TestClient; id: string; name: string };

async function account(app: FastifyInstance, name: string): Promise<Person> {
  const client = new TestClient(app);
  await client.signUp(name);
  const session = (await client.request({ url: "/api/auth/get-session" })).json<{ user: { id: string } }>();
  return { client, id: session.user.id, name };
}

describe("assistant, outcomes and moments (needs docker compose services)", () => {
  let app: FastifyInstance;
  const model = fakeModel();

  beforeAll(async () => {
    await new Promise<void>((resolve) => model.listen(0, "127.0.0.1", resolve));
    const address = model.address();
    const port = typeof address === "object" && address ? address.port : 0;
    app = await testServer({
      AI_ENABLED: "true",
      STT_PROVIDER: "openai-compatible",
      LLM_PROVIDER: "openai-compatible",
      LLM_BASE_URL: `http://127.0.0.1:${port}/v1`,
      LLM_REASONING_EFFORT: "none",
      LLM_SUGGEST_SECONDS: "1",
    });
    standInForLiveKit(app);
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    model.close();
  });

  async function meeting(payload: object = {}) {
    const host = await account(app, "Sara Ahmed");
    const bilal = await account(app, "Bilal Khan");
    const outsider = await account(app, "Zed Outsider");
    const { id, code } = (await host.client.request({ method: "POST", url: "/api/meetings", payload })).json<{ id: string; code: string }>();
    for (const person of [host, bilal]) {
      connected.set(
        `${id}|${person.id}`,
        new ParticipantInfo({
          identity: person.id,
          name: person.name,
          metadata: JSON.stringify({ role: person === host ? "host" : "participant", userId: person.id }),
        }),
      );
    }
    const call = (person: Person, method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: object) =>
      person.client.request({ method, url: `/api/meetings/${code}${path}`, ...(body ? { payload: body } : {}) });
    const activities = async (person: Person) => (await call(person, "GET", "/activities")).json<Activities>();
    /** Delivers transcript lines the way the agent does. */
    const say = async (speaker: Person, ...texts: string[]) => {
      const token = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, { identity: "agent", ttl: "1m" });
      token.addGrant({ agent: true, room: id });
      const now = Date.now();
      return app.inject({
        method: "POST",
        url: `/api/internal/meetings/${id}/transcript`,
        headers: { authorization: `Bearer ${await token.toJwt()}` },
        payload: {
          roomSid: roomRuns.get(id),
          segments: texts.map((text, index) => ({
            id: randomUUID(),
            speakerId: speaker.id,
            speakerName: speaker.name,
            text,
            startedAt: new Date(now + index).toISOString(),
            endedAt: new Date(now + index).toISOString(),
          })),
        },
      });
    };
    return { id, code, host, bilal, outsider, call, activities, say };
  }

  it("is opt-in, switched by a host, and goes off with transcription", async () => {
    const { code, host, bilal, call } = await meeting();
    const readSettings = async () =>
      (await host.client.request({ url: `/api/meetings/${code}` })).json<{ settings: { assistant: boolean; transcription: boolean } }>().settings;
    expect((await call(bilal, "POST", "/assistant", { enabled: true })).statusCode).toBe(403);
    expect((await call(bilal, "POST", "/catch-up", { range: "all" })).statusCode).toBe(409);

    expect((await call(host, "POST", "/assistant", { enabled: true })).statusCode).toBe(200);
    let settings = await readSettings();
    expect(settings).toMatchObject({ assistant: true, transcription: true });

    expect((await call(host, "POST", "/transcription", { enabled: false })).statusCode).toBe(200);
    settings = await readSettings();
    expect(settings).toMatchObject({ assistant: false, transcription: false });
  });

  it("proposes outcomes, saves only what someone confirms, and does not propose them again", async () => {
    const { host, bilal, outsider, call, activities, say } = await meeting();
    await activities(host); // Starts the session.
    await call(host, "POST", "/assistant", { enabled: true });
    expect((await say(bilal, "We will move the launch to the fifteenth of January.", "I will rewrite the sign-up screen.")).statusCode).toBe(200);

    await vi.waitFor(
      async () => {
        await app.deps.assistant.tick();
        expect((await activities(host)).suggestions).toHaveLength(2);
      },
      { timeout: 60_000, interval: 300 },
    );
    const request = prompts.find((prompt) => prompt.name === "outcomes" && prompt.text.includes("sign-up screen"));
    expect(request?.effort).toBe("none");
    expect(request?.text).toContain("Bilal Khan: I will rewrite the sign-up screen.");

    const before = await activities(bilal);
    expect(before.outcomes).toEqual([]);
    const [decision, task] = before.suggestions;
    expect(task).toMatchObject({ kind: "task", owner: "Bilal Khan" });

    expect((await call(outsider, "POST", `/suggestions/${decision!.id}/confirm`, { kind: "decision", text: "x" })).statusCode).toBe(403);
    // Confirmed with an edit; a second person acting on the same one is told it is gone.
    expect((await call(bilal, "POST", `/suggestions/${decision!.id}/confirm`, { kind: "decision", text: "Launch on 15 January" })).statusCode).toBe(200);
    expect((await call(host, "DELETE", `/suggestions/${decision!.id}`)).statusCode).toBe(409);
    expect((await call(host, "DELETE", `/suggestions/${task!.id}`)).statusCode).toBe(200);

    const after = await activities(host);
    expect(after.suggestions).toEqual([]);
    expect(after.outcomes).toMatchObject([{ kind: "decision", text: "Launch on 15 January", suggested: true, confirmedByName: "Bilal Khan" }]);

    // The model offers the same two again; neither comes back.
    const asked = prompts.length;
    await say(bilal, "So, the sign-up screen.");
    await vi.waitFor(
      async () => {
        await app.deps.assistant.tick();
        expect(prompts.length).toBeGreaterThan(asked);
      },
      { timeout: 60_000, interval: 300 },
    );
    await vi.waitFor(async () => expect((await activities(host)).suggestions).toEqual([]));
  }, 90_000);

  it("lets people write, change and remove their own decisions and tasks", async () => {
    const { host, bilal, call, activities } = await meeting();
    expect((await call(bilal, "POST", "/outcomes", { kind: "task", text: "  Book the room  ", owner: "Sara" })).statusCode).toBe(201);
    const [mine] = (await activities(host)).outcomes;
    expect(mine).toMatchObject({ text: "Book the room", owner: "Sara", suggested: false });
    expect((await call(host, "PATCH", `/outcomes/${mine!.id}`, { kind: "decision", text: "Use room two", owner: "Sara" })).statusCode).toBe(200);
    expect((await activities(bilal)).outcomes[0]).toMatchObject({ kind: "decision", owner: null });
    await call(host, "POST", "/outcomes", { kind: "decision", text: "Ship on Friday" });
    const hosts = (await activities(bilal)).outcomes.find((entry) => entry.text === "Ship on Friday");
    expect((await call(bilal, "DELETE", `/outcomes/${hosts!.id}`)).statusCode).toBe(403);
    expect((await call(host, "DELETE", `/outcomes/${hosts!.id}`)).statusCode).toBe(200);
  });

  it("saves the last half minute as a moment, once per press", async () => {
    const { host, bilal, call, activities } = await meeting();
    await activities(host);
    expect((await call(bilal, "POST", "/moments")).statusCode).toBe(201);
    await call(bilal, "POST", "/moments");
    const seen = (await activities(host)).moments;
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ savedByName: "Bilal Khan", mine: false });
    expect(new Date(seen[0]!.endedAt).getTime() - new Date(seen[0]!.startedAt).getTime()).toBeLessThanOrEqual(30_000);
  });

  it("catches someone up with real timestamps and summarizes the meeting afterwards", async () => {
    const { id, code, host, bilal, call, activities, say } = await meeting();
    const { sessionId } = await activities(host);
    await call(host, "POST", "/assistant", { enabled: true });
    await say(host, "We will move the launch.", "The budget is approved.");
    await app.deps.sessions.attendeeJoined(sessionId, host.id, host.name);

    const caught = (await call(bilal, "POST", "/catch-up", { range: "all" })).json<CatchUp>();
    expect(caught.points).toHaveLength(1);
    expect(caught.points[0]!.text).toBe("The launch moved.");
    expect(new Date(caught.points[0]!.at).getTime()).toBeGreaterThan(new Date(caught.from).getTime());

    // While the meeting runs there is no summary to write.
    expect((await host.client.request({ method: "POST", url: `/api/sessions/${sessionId}/summary` })).statusCode).toBe(409);
    await app.deps.sessions.close(roomRuns.get(id)!);
    expect((await host.client.request({ method: "POST", url: `/api/sessions/${sessionId}/summary` })).statusCode).toBe(202);
    const recap = async () => (await host.client.request({ url: `/api/sessions/${sessionId}` })).json<Recap>();
    await vi.waitFor(async () => expect((await recap()).summary?.status).toBe("ready"));
    expect(await recap()).toMatchObject({ assistant: true, canSummarize: true, summary: { overview: "They planned the launch." } });
    expect(code).toBeTruthy();

    // Deleting the transcript takes the summary made from it.
    expect((await host.client.request({ method: "DELETE", url: `/api/sessions/${sessionId}/transcript` })).statusCode).toBe(200);
    expect((await recap()).summary).toBeNull();
  }, 90_000);

  it("keeps an end-to-end encrypted meeting away from recording, transcription and the assistant", async () => {
    const check = "a".repeat(43);
    const { host, call } = await meeting({ encryptionCheck: check });
    for (const [path, body] of [
      ["/assistant", { enabled: true }],
      ["/transcription", { enabled: true }],
      ["/recording", undefined],
    ] as const) {
      const response = await call(host, "POST", path, body);
      expect(response.statusCode, path).toBe(403);
      expect(response.json<{ error: { message: string } }>().error.message).toContain("end-to-end encrypted");
    }
    const scheduled = await host.client.request({
      method: "POST",
      url: "/api/meetings",
      payload: {
        encryptionCheck: check,
        schedule: { startsAt: new Date(Date.now() + 3_600_000).toISOString(), durationMinutes: 30, timeZone: "UTC", recurrence: "none" },
      },
    });
    expect(scheduled.statusCode).toBe(400);
  });

  it("keeps each account's preferences, filling in what is missing", async () => {
    const person = await account(app, "Sara Ahmed");
    const read = async () => (await person.client.request({ url: "/api/me/preferences" })).json<{ preferences: unknown }>().preferences;
    expect(await read()).toBeNull();
    const saved = await person.client.request({
      method: "PUT",
      url: "/api/me/preferences",
      payload: { appearance: { accent: "#3366ff", density: "nonsense" }, dockOrder: ["moment", "mic", "moment"] },
    });
    expect(saved.statusCode).toBe(200);
    expect(await read()).toMatchObject({
      theme: "system",
      appearance: { accent: "#3366ff", density: "comfortable" },
      dockOrder: ["moment", "mic", "camera", "share", "react", "hand", "catchup"],
    });
    const guest = new TestClient(app);
    await guest.signInAsGuest();
    expect((await guest.request({ url: "/api/me/preferences" })).statusCode).toBe(403);
  });
});
