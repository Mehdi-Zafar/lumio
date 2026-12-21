import { EventEmitter } from "node:events";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { WebSocket } from "ws";
import { describe, expect, it } from "vitest";
import type { SessionUser } from "../http";
import { RealtimeHub } from "./hub";

/** Just enough of a Redis connection for the hub: subscribe/unsubscribe/publish and the event hooks. */
function fakeRedis(): Redis {
  const redis = new EventEmitter() as EventEmitter & Record<string, unknown>;
  redis.subscribe = () => Promise.resolve(1);
  redis.unsubscribe = () => Promise.resolve(1);
  redis.publish = () => Promise.resolve(1);
  redis.disconnect = () => undefined;
  return redis as unknown as Redis;
}

function fakeSocket() {
  const socket = new EventEmitter() as EventEmitter & { readyState: number; OPEN: number; sent: string[]; send: (data: string) => void; close: () => void };
  socket.OPEN = 1;
  socket.readyState = 1;
  socket.sent = [];
  socket.close = () => undefined;
  socket.send = (data: string) => {
    socket.sent.push(data);
  };
  return socket;
}

const log = { warn: () => undefined } as unknown as FastifyInstance["log"];
const user: SessionUser = { id: "u1", name: "Una", email: "una@example.com", isAnonymous: false };
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe("realtime hub", () => {
  it("answers a subscribe that arrives while the connection is still being set up", async () => {
    const hub = new RealtimeHub(fakeRedis(), fakeRedis(), log);
    hub.authorize("conv:", () => Promise.resolve(true));
    // Presence is the slow part of setting up; the client has already sent its subscription by then.
    hub.usePresence({
      connect: () => wait(80),
      disconnect: () => Promise.resolve(),
      activity: () => Promise.resolve(),
      heartbeat: () => Promise.resolve(),
    });

    const socket = fakeSocket();
    const attached = hub.attach(socket as unknown as WebSocket, user);
    socket.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", topic: "conv:a" })));
    socket.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", topic: "conv:b" })));
    await attached;
    await wait(20);

    const answers = socket.sent.map((raw) => JSON.parse(raw) as { type: string; topic?: string });
    expect(answers).toEqual([
      { type: "subscribed", topic: "conv:a" },
      { type: "subscribed", topic: "conv:b" },
    ]);
    await hub.close();
  });

  it("also replays what was collected before it took over, ahead of later messages", async () => {
    const hub = new RealtimeHub(fakeRedis(), fakeRedis(), log);
    hub.authorize("conv:", () => Promise.resolve(true));
    hub.usePresence({
      connect: () => wait(40),
      disconnect: () => Promise.resolve(),
      activity: () => Promise.resolve(),
      heartbeat: () => Promise.resolve(),
    });

    const socket = fakeSocket();
    const early = [Buffer.from(JSON.stringify({ type: "subscribe", topic: "conv:first" }))];
    const attached = hub.attach(socket as unknown as WebSocket, user, early);
    socket.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", topic: "conv:second" })));
    await attached;
    await wait(20);

    const topicsAnswered = socket.sent.map((raw) => (JSON.parse(raw) as { topic?: string }).topic);
    expect(topicsAnswered).toEqual(["conv:first", "conv:second"]);
    await hub.close();
  });
});
