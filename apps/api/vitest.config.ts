import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Integration tests share Postgres/Redis; run files one at a time.
    fileParallelism: false,
    testTimeout: 20_000,
    env: {
      BETTER_AUTH_SECRET: "test-secret-0123456789abcdefghijklmnop",
      LIVEKIT_API_KEY: "devkey",
      LIVEKIT_API_SECRET: "lumio-dev-secret-change-me-0123456789abcdef",
    },
  },
});
