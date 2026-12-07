import type { FastifyPluginAsync } from "fastify";

async function check(probe: () => Promise<unknown>): Promise<"ok" | "down"> {
  try {
    await probe();
    return "ok";
  } catch {
    return "down";
  }
}

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get("/health", async (_request, reply) => {
    const { sql, redis } = app.deps;
    const [database, cache] = await Promise.all([check(() => sql`select 1`), check(() => redis.ping())]);
    const healthy = database === "ok" && cache === "ok";
    return reply.code(healthy ? 200 : 503).send({ status: healthy ? "ok" : "degraded", database, redis: cache });
  });
};
