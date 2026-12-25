import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

const envFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const SERVER_START_MS = 180_000;

// The desktop app loads the web app from a running server, so the tests need the same stack as the web ones.
export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? [["github"]] : [["list"]],
  use: { actionTimeout: 30_000, trace: "retain-on-failure" },
  webServer: [
    { command: "pnpm --filter @lumio/api dev", url: "http://localhost:3001/api/health", reuseExistingServer: true, timeout: SERVER_START_MS },
    { command: "pnpm --filter @lumio/web dev", url: "http://localhost:5173", reuseExistingServer: true, timeout: SERVER_START_MS },
  ],
});
