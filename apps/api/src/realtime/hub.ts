import { ClientMessage, topics, type ServerEvent } from "@lumio/shared";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { WebSocket } from "ws";
import type { SessionUser } from "../http";

const CHANNEL_PREFIX = "rt:";

/** Decides whether `user` may subscribe to `topic`. Return true to allow. */
export type TopicAuthorizer = (user: SessionUser, topic: string) => Promise<boolean>;

type Connection = { socket: WebSocket; user: SessionUser; topics: Set<string>; alive: boolean };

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

  constructor(
    private readonly publisher: Redis,
    private readonly subscriber: Redis,
    private readonly log: FastifyInstance["log"],
  ) {
    this.subscriber.on("message", (channel: string, message: string) => {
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
    this.heartbeat = setInterval(() => this.sweep(), 30_000);
  }

  /** Registers an authorizer for topics starting with `prefix`. */
  authorize(prefix: string, authorize: TopicAuthorizer): void {
    this.authorizers.push({ prefix, authorize });
  }

  async publish(topic: string, event: ServerEvent): Promise<void> {
    await this.publisher.publish(CHANNEL_PREFIX + topic, JSON.stringify(event));
  }

  /** Number of open sockets for a user on this instance (used for presence later). */
  connectionCount(userId: string): number {
    let count = 0;
    for (const connection of this.connections) {
      if (connection.user.id === userId) {
        count += 1;
      }
    }
    return count;
  }

  async attach(socket: WebSocket, user: SessionUser, early: Buffer[] = []): Promise<void> {
    const connection: Connection = { socket, user, topics: new Set(), alive: true };
    this.connections.add(connection);
    await this.subscribe(connection, topics.user(user.id));

    socket.on("pong", () => {
      connection.alive = true;
    });
    socket.on("message", (raw: Buffer) => {
      void this.onMessage(connection, raw);
    });
    socket.on("close", () => {
      void this.detach(connection);
    });
    for (const raw of early) {
      await this.onMessage(connection, raw);
    }
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeat);
    for (const connection of this.connections) {
      connection.socket.close(1001, "Server shutting down");
    }
    this.subscriber.disconnect();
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
    if (!set) {
      set = new Set();
      this.local.set(topic, set);
      await this.subscriber.subscribe(CHANNEL_PREFIX + topic);
    }
    set.add(connection);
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
  }

  private sweep(): void {
    for (const connection of this.connections) {
      if (!connection.alive) {
        connection.socket.terminate();
        continue;
      }
      connection.alive = false;
      connection.socket.ping();
    }
  }
}
