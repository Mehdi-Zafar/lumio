import { ServerEvent, type ClientMessage } from "@lumio/shared";
import { useEffect, useRef } from "react";

type Listener = (event: ServerEvent) => void;

/**
 * Single app WebSocket per tab with automatic reconnect. Topics are re-subscribed after reconnecting.
 * The server authorizes every subscription; the user topic is subscribed automatically.
 */
class RealtimeClient {
  private socket: WebSocket | null = null;
  private readonly listeners = new Set<Listener>();
  private readonly topics = new Map<string, number>();
  private readonly openListeners = new Set<() => void>();
  private retry = 0;
  private timer: number | undefined;
  private wanted = false;
  private idle = false;

  start(): void {
    this.wanted = true;
    if (!this.socket || this.socket.readyState === WebSocket.CLOSED) {
      this.connect();
    }
  }

  stop(): void {
    this.wanted = false;
    window.clearTimeout(this.timer);
    this.socket?.close(1000);
    this.socket = null;
  }

  /** Reconnects (e.g. after signing in as a guest, so the new session cookie is used). */
  restart(): void {
    this.socket?.close(1000);
    this.socket = null;
    this.start();
  }

  subscribe(topic: string): () => void {
    this.topics.set(topic, (this.topics.get(topic) ?? 0) + 1);
    this.send({ type: "subscribe", topic });
    return () => {
      const count = (this.topics.get(topic) ?? 1) - 1;
      if (count <= 0) {
        this.topics.delete(topic);
        this.send({ type: "unsubscribe", topic });
      } else {
        this.topics.set(topic, count);
      }
    };
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Called after every (re)connect, so callers can refetch anything missed while offline. */
  onOpen(listener: () => void): () => void {
    this.openListeners.add(listener);
    return () => this.openListeners.delete(listener);
  }

  /** "Typing…" in a conversation topic this tab is subscribed to. The server throttles relays. */
  typing(topic: string): void {
    this.send({ type: "typing", topic });
  }

  /** Reports whether this tab is idle; the server combines tabs into online / away. */
  setIdle(idle: boolean): void {
    if (this.idle === idle) {
      return;
    }
    this.idle = idle;
    this.send({ type: "activity", idle });
  }

  private send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private connect(): void {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
    this.socket = socket;
    socket.addEventListener("open", () => {
      const reconnected = this.retry > 0;
      this.retry = 0;
      for (const topic of this.topics.keys()) {
        this.send({ type: "subscribe", topic });
      }
      if (this.idle) {
        this.send({ type: "activity", idle: true });
      }
      if (reconnected) {
        for (const listener of this.openListeners) {
          listener();
        }
      }
    });
    socket.addEventListener("message", (message: MessageEvent<string>) => {
      let parsed: ReturnType<typeof ServerEvent.safeParse>;
      try {
        parsed = ServerEvent.safeParse(JSON.parse(message.data));
      } catch {
        return;
      }
      if (parsed.success) {
        for (const listener of this.listeners) {
          listener(parsed.data);
        }
      }
    });
    socket.addEventListener("close", () => {
      if (this.socket !== socket || !this.wanted) {
        return;
      }
      this.socket = null;
      const delay = Math.min(15_000, 500 * 2 ** this.retry);
      this.retry += 1;
      this.timer = window.setTimeout(() => this.connect(), delay);
    });
  }
}

export const realtime = new RealtimeClient();

/** Subscribes to a topic while mounted (null = none) and calls `onEvent` for every server event. */
export function useRealtime(topic: string | null, onEvent: Listener): void {
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    realtime.start();
    return realtime.on((event) => handler.current(event));
  }, []);

  useEffect(() => {
    if (!topic) {
      return;
    }
    return realtime.subscribe(topic);
  }, [topic]);
}
