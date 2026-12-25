import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // e2e/ holds Playwright tests, which Vitest must not pick up.
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
