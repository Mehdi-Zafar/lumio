import { randomUUID } from "node:crypto";
import { ClientMessage, topics, type ServerEvent } from "@lumio/shared";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { WebSocket } from "ws";
import type { SessionUser } from "../http";

const CHANNEL_PREFIX = "rt:";
/** Control channel: tells every API instance to drop a user's subscription to a topic. */
const CONTROL_CHANNEL = "rtctl:revoke";
/** Typing notices are relayed at most this often per socket and topic. */
const TYPING_INTERVAL_MS = 2000;

/** A tab subscribes to everything it shows when it connects, so a burst is normal; a steady flood is not. */
const MESSAGE_BURST = 1000;
const MESSAGES_PER_SECOND = 20;
/** Far above what the app uses; keeps one socket from filling the server with subscriptions. */
const MAX_TOPICS = 2000;

/** Decides whether `user` may subscribe to `topic`. Return true to allow. */
export type TopicAuthorizer = (user: SessionUser, topic: string) => Promise<boolean>;

/** Presence callbacks for account holders' sockets (guests have no presence). */
export type PresenceHooks = {
  connect: (userId: string, connectionId: string) => Promise<void>;
  disconnect: (userId: string, connectionId: string) => Promise<void>;
  activity: (userId: string, connectionId: string, idle: boolean) => Promise<void>;
  heartbeat: (entries: Array<{ userId: string; connectionId: string }>) => Promise<void>;
};

type Connection = {
  id: string;
  socket: WebSocket;
  user: SessionUser;
  topics: Set<string>;
  alive: boolean;
  typedAt: Map<string, number>;
  /** Messages this socket may still send right now; refills over time. */
  allowance: number;
  allowanceAt: number;
};

/**
 * App-level realtime hub. Each WebSocket is authenticated by the session cookie and auto-subscribed to its
 * user topic; other topics need an authorizer. Events fan out through Redis pub/sub so several API instances
 * can serve the same users.
 */
export class RealtimeHub {
  private readonly local = new Map<string, Set<Connection>>();
  private readonly authorizers: Array<{ prefix: string; authorize: TopicAuthorizer }> = [];
  private readonly connections = new Set<Connection>();
  private heartbeat: NodeJS.Timeout | undefined;
  private presence: PresenceHooks | null = null;
  private readonly revokeListeners: Array<(userId: string, topic: string) => void> = [];

  constructor(
    private readonly publisher: Redis,
    private readonly subscriber: Redis,
    private readonly log: FastifyInstance["log"],
  ) {
    this.subscriber.on("message", (channel: string, message: string) => {
      if (channel === CONTROL_CHANNEL) {
        this.guard(this.onRevoke(message), "revoke");
        return;
      }
      if (!channel.startsWith(CHANNEL_PREFIX)) {
        return;
      }
      const topic = channel.slice(CHANNEL_PREFIX.length);
      for (const connection of this.local.get(topic) ?? []) {
        if (connection.socket.readyState === connection.socket.OPEN) {
          connection.socket.send(message);
        }
      }
    });
    // A Redis outage must not take the process down: commands fail, are logged, and ioredis resubscribes to
    // everything once it reconnects.
    this.subscriber.on("error", (error: Error) => this.log.warn({ err: error.message }, "redis subscriber error"));
    this.guard(this.subscriber.subscribe(CONTROL_CHANNEL), "subscribe");
    this.heartbeat = setInterval(() => this.sweep(), 30_000);
  }

  /** Runs a background step, logging instead of crashing when it fails. */
  private guard(step: Promise<unknown>, what: string): void {
    step.catch((error: unknown) => this.log.warn({ err: error instanceof Error ? error.message : error }, `realtime ${what} failed`));
  }

  usePresence(hooks: PresenceHooks): void {
    this.presence = hooks;
  }

  /** Calls `listener` on every instance when access is withdrawn with `revoke`. */
  onRevoked(listener: (userId: string, topic: string) => void): void {
    this.revokeListeners.push(listener);
  }

  /** Removes `userId`'s subscription to `topic` on every instance (e.g. after leaving a conversation). */
  async revoke(userId: string, topic: string): Promise<void> {
    await this.publisher.publish(CONTROL_CHANNEL, JSON.stringify({ userId, topic }));
  }

  /** Registers an authorizer for topics starting with `prefix`. */
  authorize(prefix: string, authorize: TopicAuthorizer): void {
    this.authorizers.push({ prefix, authorize });
  }

  async publish(topic: string, event: ServerEvent): Promise<void> {
    await this.publisher.publish(CHANNEL_PREFIX + topic, JSON.stringify(event));
  }

  async attach(socket: WebSocket, user: SessionUser, early: Buffer[] = []): Promise<void> {
    const connection: Connection = {
      id: randomUUID(),
      socket,
      user,
      topics: new Set(),
      alive: true,
      typedAt: new Map(),
      allowance: MESSAGE_BURST,
      allowanceAt: Date.now(),
    };
    this.connections.add(connection);

    // The listener is registered before the first await: a client sends its subscriptions the moment the socket
    // opens, and anything that arrives while the user topic and presence are set up must be held, not dropped.
    // Held messages run first and in order; later ones wait for the same setup and then run as they come.
    let ready = false;
    const held: Buffer[] = [...early];
    socket.on("message", (raw: Buffer) => {
      if (!this.spend(connection)) {
        socket.close(1008, "Too many messages");
        return;
      }
      if (ready) {
        this.guard(this.onMessage(connection, raw), "message");
      } else {
        held.push(raw);
      }
    });
    socket.on("pong", () => {
      connection.alive = true;
    });
    socket.on("close", () => {
      this.guard(this.detach(connection), "disconnect");
    });

    await this.subscribe(connection, topics.user(user.id));
    if (!user.isAnonymous) {
      await this.callPresence(() => this.presence?.connect(user.id, connection.id));
    }
    // `ready` is set in the same turn as the last check, so nothing can slip between the drain and live handling.
    while (held.length > 0) {
      const raw = held.shift();
      if (raw) {
        await this.onMessage(connection, raw).catch((error: unknown) =>
          this.log.warn({ err: error instanceof Error ? error.message : error }, "realtime message failed"),
        );
      }
    }
    ready = true;
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeat);
    for (const connection of this.connections) {
      connection.socket.close(1001, "Server shutting down");
    }
    this.subscriber.disconnect();
  }

  private spend(connection: Connection): boolean {
    const now = Date.now();
    const refill = ((now - connection.allowanceAt) / 1000) * MESSAGES_PER_SECOND;
    connection.allowance = Math.min(MESSAGE_BURST, connection.allowance + refill) - 1;
    connection.allowanceAt = now;
    return connection.allowance >= 0;
  }

  private send(connection: Connection, event: ServerEvent): void {
    if (connection.socket.readyState === connection.socket.OPEN) {
      connection.socket.send(JSON.stringify(event));
    }
  }

  private async onMessage(connection: Connection, raw: Buffer): Promise<void> {
    if (raw.length > 4096) {
      this.send(connection, { type: "error", message: "Message too large." });
      return;
    }
    let parsed: ReturnType<typeof ClientMessage.safeParse>;
    try {
      parsed = ClientMessage.safeParse(JSON.parse(raw.toString("utf8")));
    } catch {
      this.send(connection, { type: "error", message: "Invalid message." });
      return;
    }
    if (!parsed.success) {
      this.send(connection, { type: "error", message: "Invalid message." });
      return;
    }
    const message = parsed.data;
    switch (message.type) {
      case "ping":
        this.send(connection, { type: "pong" });
        return;
      case "subscribe": {
        if (connection.topics.size >= MAX_TOPICS) {
          this.send(connection, { type: "error", message: "Too many subscriptions." });
          return;
        }
        const allowed = await this.isAllowed(connection.user, message.topic);
        if (!allowed) {
          this.send(connection, { type: "error", message: "Not allowed to subscribe to that topic." });
          return;
        }
        await this.subscribe(connection, message.topic);
        this.send(connection, { type: "subscribed", topic: message.topic });
        return;
      }
      case "unsubscribe":
        await this.unsubscribe(connection, message.topic);
        return;
      case "typing":
        await this.relayTyping(connection, message.topic);
        return;
      case "activity":
        if (!connection.user.isAnonymous) {
          await this.callPresence(() => this.presence?.activity(connection.user.id, connection.id, message.idle));
        }
        return;
    }
  }

  /** Relays "typing" to a conversation the socket is already subscribed to (and so was authorized for). */
  private async relayTyping(connection: Connection, topic: string): Promise<void> {
    const match = /^conv:(.+)$/.exec(topic);
    if (!match?.[1] || !connection.topics.has(topic)) {
      return;
    }
    const now = Date.now();
    if (now - (connection.typedAt.get(topic) ?? 0) < TYPING_INTERVAL_MS) {
      return;
    }
    connection.typedAt.set(topic, now);
    await this.publish(topic, { type: "typing", conversationId: match[1], userId: connection.user.id });
  }

  private async onRevoke(raw: string): Promise<void> {
    let parsed: { userId?: unknown; topic?: unknown };
    try {
      parsed = JSON.parse(raw) as { userId?: unknown; topic?: unknown };
    } catch {
      return;
    }
    if (typeof parsed.userId !== "string" || typeof parsed.topic !== "string") {
      return;
    }
    for (const listener of this.revokeListeners) {
      listener(parsed.userId, parsed.topic);
    }
    for (const connection of this.local.get(parsed.topic) ?? []) {
      if (connection.user.id === parsed.userId) {
        await this.unsubscribe(connection, parsed.topic);
      }
    }
  }

  private async callPresence(run: () => Promise<void> | undefined): Promise<void> {
    try {
      await run();
    } catch (error) {
      this.log.warn({ err: error instanceof Error ? error.message : error }, "presence update failed");
    }
  }

  private async isAllowed(user: SessionUser, topic: string): Promise<boolean> {
    if (topic === topics.user(user.id)) {
      return true;
    }
    const match = this.authorizers.find((entry) => topic.startsWith(entry.prefix));
    if (!match) {
      return false;
    }
    try {
      return await match.authorize(user, topic);
    } catch (error) {
      this.log.warn({ err: error instanceof Error ? error.message : error, topic }, "topic authorization failed");
      return false;
    }
  }

  private async subscribe(connection: Connection, topic: string): Promise<void> {
    if (connection.topics.has(topic)) {
      return;
    }
    connection.topics.add(topic);
    let set = this.local.get(topic);
    const first = !set;
    if (!set) {
      set = new Set();
      this.local.set(topic, set);
    }
    set.add(connection);
    if (first) {
      // Kept even if this fails: the socket stays registered, and the subscription is retried on reconnect.
      this.guard(this.subscriber.subscribe(CHANNEL_PREFIX + topic), "subscribe");
    }
  }

  private async unsubscribe(connection: Connection, topic: string): Promise<void> {
    connection.topics.delete(topic);
    const set = this.local.get(topic);
    if (!set) {
      return;
    }
    set.delete(connection);
    if (set.size === 0) {
      this.local.delete(topic);
      await this.subscriber.unsubscribe(CHANNEL_PREFIX + topic);
    }
  }

  private async detach(connection: Connection): Promise<void> {
    this.connections.delete(connection);
    for (const topic of [...connection.topics]) {
      await this.unsubscribe(connection, topic);
    }
    if (!connection.user.isAnonymous) {
      await this.callPresence(() => this.presence?.disconnect(connection.user.id, connection.id));
    }
  }

  private sweep(): void {
    const live: Array<{ userId: string; connectionId: string }> = [];
    for (const connection of this.connections) {
      if (!connection.alive) {
        connection.socket.terminate();
        continue;
      }
      connection.alive = false;
      connection.socket.ping();
      if (!connection.user.isAnonymous) {
        live.push({ userId: connection.user.id, connectionId: connection.id });
      }
    }
    void this.callPresence(() => this.presence?.heartbeat(live));
  }
}
