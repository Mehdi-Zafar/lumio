import type { FastifyPluginAsync } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import type { SessionUser } from "../http";
import type { RealtimeHub } from "../realtime/hub";

/** WebSocket endpoint for app events. Same-origin only, authenticated by the session cookie. */
export function wsRoutes(hub: RealtimeHub): FastifyPluginAsync {
  return async (app) => {
    const { auth, config } = app.deps;

    app.get("/ws", { websocket: true }, async (socket, request) => {
      // Hold messages that arrive while the session is looked up, then replay them.
      const early: Buffer[] = [];
      const collect = (data: Buffer) => early.push(data);
      socket.on("message", collect);

      const origin = request.headers.origin;
      if (origin !== config.APP_ORIGIN) {
        socket.close(4403, "Origin not allowed");
        return;
      }
      const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
      if (!session) {
        socket.close(4401, "Sign in required");
        return;
      }
      const user: SessionUser = {
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
        isAnonymous: Boolean((session.user as { isAnonymous?: boolean | null }).isAnonymous),
      };
      socket.off("message", collect);
      await hub.attach(socket, user, early);
    });
  };
}
