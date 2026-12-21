import { account, session, user, verification, type Database } from "@lumio/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { anonymous } from "better-auth/plugins";
import type { Redis } from "ioredis";
import type { Config } from "./config";
import type { Mailer } from "./services/email";

export function googleEnabled(config: Config): boolean {
  return Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET);
}

/**
 * Better Auth instance: email + password, optional Google, and anonymous guests (join by link).
 * Sessions are HTTP-only cookies; rate-limit counters live in Redis.
 */
export function createAuth(config: Config, db: Database, redis: Redis, mailer: Mailer) {
  // Both need a way to reach the person, so neither exists without outgoing mail.
  const passwordReset = mailer.enabled
    ? {
        sendResetPassword: async ({ user: person, url }: { user: { email: string; name: string }; url: string }) => {
          mailer.send({
            to: person.email,
            subject: "Reset your Lumio password",
            text: `Hello ${person.name},\n\nSet a new password here:\n${url}\n\nThe link works once, for one hour. If you did not ask for it, you can ignore this message.\n`,
          });
        },
        revokeSessionsOnPasswordReset: true,
        requireEmailVerification: config.EMAIL_VERIFICATION,
      }
    : {};
  const verificationMail = mailer.enabled
    ? {
        emailVerification: {
          sendOnSignUp: true,
          sendOnSignIn: config.EMAIL_VERIFICATION,
          autoSignInAfterVerification: true,
          sendVerificationEmail: async ({ user: person, url }: { user: { email: string; name: string }; url: string }) => {
            mailer.send({
              to: person.email,
              subject: "Confirm your Lumio email address",
              text: `Hello ${person.name},\n\nConfirm your email address here:\n${url}\n\nIf you did not create a Lumio account, you can ignore this message.\n`,
            });
          },
        },
      }
    : {};
  const secure = config.APP_ORIGIN.startsWith("https://");
  const google = googleEnabled(config)
    ? { google: { clientId: config.GOOGLE_CLIENT_ID ?? "", clientSecret: config.GOOGLE_CLIENT_SECRET ?? "" } }
    : {};

  return betterAuth({
    appName: "Lumio",
    baseURL: config.APP_ORIGIN,
    basePath: "/api/auth",
    secret: config.BETTER_AUTH_SECRET,
    trustedOrigins: [config.APP_ORIGIN],
    database: drizzleAdapter(db, { provider: "pg", schema: { user, session, account, verification } }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
      ...passwordReset,
    },
    ...verificationMail,
    socialProviders: google,
    plugins: [anonymous({ emailDomainName: "guest.lumio.invalid" })],
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    secondaryStorage: {
      get: async (key) => redis.get(`auth:${key}`),
      set: async (key, value, ttl) => {
        if (ttl) {
          await redis.set(`auth:${key}`, value, "EX", ttl);
        } else {
          await redis.set(`auth:${key}`, value);
        }
      },
      delete: async (key) => {
        await redis.del(`auth:${key}`);
      },
      getAndDelete: async (key) => redis.getdel(`auth:${key}`),
      increment: async (key, ttl) => {
        // INCR and set the TTL only when the counter is created, atomically.
        const script = "local v = redis.call('INCR', KEYS[1]) if v == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return v";
        const value = await redis.eval(script, 1, `auth:${key}`, String(ttl));
        return Number(value);
      },
    },
    rateLimit: {
      enabled: config.NODE_ENV !== "test",
      storage: "secondary-storage",
      window: 60,
      max: 60 * config.AUTH_RATE_LIMIT_SCALE,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 * config.AUTH_RATE_LIMIT_SCALE },
        "/sign-up/email": { window: 60, max: 5 * config.AUTH_RATE_LIMIT_SCALE },
        "/sign-in/anonymous": { window: 60, max: 20 * config.AUTH_RATE_LIMIT_SCALE },
        // Each of these sends mail to an address the visitor chooses.
        "/request-password-reset": { window: 300, max: 3 * config.AUTH_RATE_LIMIT_SCALE },
        "/send-verification-email": { window: 300, max: 3 * config.AUTH_RATE_LIMIT_SCALE },
      },
    },
    advanced: {
      useSecureCookies: secure,
      cookiePrefix: "lumio",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure },
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
    },
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;
