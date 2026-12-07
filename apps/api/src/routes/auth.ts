import type { FastifyPluginAsync } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import type { Auth } from "../auth";

/**
 * Mounts Better Auth under /api/auth/*. The request is forwarded as a Fetch Request with its raw
 * body, and every Set-Cookie header from the response is copied back individually.
 */
export function authRoutes(auth: Auth): FastifyPluginAsync {
  return async (app) => {
    app.removeAllContentTypeParsers();
    app.addContentTypeParser("*", { parseAs: "string" }, (_request, body, done) => done(null, body));

    app.route({
      method: ["GET", "POST"],
      url: "/auth/*",
      config: { rateLimit: false },
      handler: async (request, reply) => {
        const origin = app.deps.config.APP_ORIGIN;
        const url = new URL(request.url, origin);
        const body = typeof request.body === "string" && request.body.length > 0 ? request.body : undefined;
        const fetchRequest = new Request(url, {
          method: request.method,
          headers: fromNodeHeaders(request.headers),
          ...(body === undefined || request.method === "GET" ? {} : { body }),
        });

        const response = await auth.handler(fetchRequest);

        reply.status(response.status);
        for (const cookie of response.headers.getSetCookie()) {
          reply.header("set-cookie", cookie);
        }
        response.headers.forEach((value, key) => {
          if (key !== "set-cookie" && key !== "content-length") {
            reply.header(key, value);
          }
        });
        const text = await response.text();
        return reply.send(text.length > 0 ? text : null);
      },
    });
  };
}
