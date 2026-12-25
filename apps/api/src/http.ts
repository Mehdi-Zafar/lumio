import { AppError } from "@lumio/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { z } from "zod";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  isAnonymous: boolean;
};

declare module "fastify" {
  interface FastifyRequest {
    sessionUser: SessionUser | null;
  }
}

/** Parses `data` with `schema` or throws a 400 with field messages the UI can show. */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new AppError("bad_request", first?.message ?? "Invalid request.", {
      fields: result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    });
  }
  return result.data;
}

export function requireUser(request: FastifyRequest): SessionUser {
  if (!request.sessionUser) {
    throw new AppError("unauthorized", "Sign in or join as a guest to continue.");
  }
  return request.sessionUser;
}

export function requireAccount(request: FastifyRequest): SessionUser {
  const sessionUser = requireUser(request);
  if (sessionUser.isAnonymous) {
    throw new AppError("forbidden", "Create a free account to do this.");
  }
  return sessionUser;
}

/**
 * What the log says about a request. Addresses can carry secrets (password reset and email tokens, sign-in codes)
 * and private words (searches, file names), so the query string and the token in a reset link are left out.
 */
export function loggedRequest(request: FastifyRequest) {
  const path = request.url.split("?", 1)[0] ?? "";
  return {
    method: request.method,
    url: path.replace(/^(\/api\/auth\/reset-password\/).+/, "$1[token]"),
    host: request.host,
    remoteAddress: request.ip,
  };
}

/**
 * The network behind an address, for limits per place rather than per person: a home or phone line usually has a
 * whole IPv6 /64 to itself, so its addresses count as one.
 */
export function networkOf(ip: string): string {
  if (!ip.includes(":")) {
    return ip;
  }
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped?.[1]) {
    return mapped[1];
  }
  const [head = "", tail] = (ip.split("%", 1)[0] ?? "").split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array<string>(zeros).fill("0"), ...right].slice(0, 4);
  return `${groups.map((group) => group.toLowerCase().replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** The API only answers with data: nothing it sends should run, be framed, be guessed at or be kept. */
export function installSecurityHeaders(app: FastifyInstance): void {
  app.addHook("onSend", async (_request, reply) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("x-frame-options", "DENY");
    reply.header("referrer-policy", "no-referrer");
    reply.header("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    if (!reply.hasHeader("cache-control")) {
      reply.header("cache-control", "no-store");
    }
  });
}

/** Converts thrown errors into the shared ApiErrorBody shape. Internal details are never leaked. */
export function installErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: unknown, request: FastifyRequest, reply: FastifyReply) => {
    if (error instanceof AppError) {
      return reply.code(error.status).send(error.toBody());
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 429) {
      return reply.code(429).send(new AppError("rate_limited", "Too many attempts. Wait a moment and try again.").toBody());
    }
    if (status && status >= 400 && status < 500) {
      const message = error instanceof Error ? error.message : "Invalid request.";
      return reply.code(status).send(new AppError("bad_request", message).toBody());
    }
    request.log.error({ err: error }, "unhandled error");
    return reply.code(500).send(new AppError("internal", "Something went wrong on our side. Please try again.").toBody());
  });

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send(new AppError("not_found", "Not found.").toBody());
  });
}
