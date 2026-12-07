import { randomBytes } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { parse } from "../http";

const MAX_PROBE_BYTES = 512 * 1024;

/** Endpoints the pre-join network check and connection doctor measure latency and throughput against. */
export const networkRoutes: FastifyPluginAsync = async (app) => {
  app.addContentTypeParser("application/octet-stream", { parseAs: "buffer", bodyLimit: MAX_PROBE_BYTES }, (_r, body, done) =>
    done(null, body),
  );

  app.get("/network/ping", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (_request, reply) => {
    return reply.header("cache-control", "no-store").send({ ok: true });
  });

  app.get<{ Querystring: { bytes?: string } }>(
    "/network/download",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const { bytes } = parse(z.object({ bytes: z.coerce.number().int().min(1024).max(MAX_PROBE_BYTES) }), request.query);
      return reply
        .header("cache-control", "no-store")
        .header("content-type", "application/octet-stream")
        .send(randomBytes(bytes));
    },
  );

  app.post("/network/upload", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request) => {
    const size = Buffer.isBuffer(request.body) ? request.body.length : 0;
    return { received: size };
  });
};
