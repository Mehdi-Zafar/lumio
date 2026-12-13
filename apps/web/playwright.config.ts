import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// The servers read the root .env themselves; tests need it to know whether transcription is configured.
const envFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}
const transcription = process.env.STT_PROVIDER === "openai-compatible";

const webPort = Number(process.env.E2E_WEB_PORT ?? 5173);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${webPort}`;

/** Chromium with fake camera and microphone, so calls run without hardware or permission prompts. */
const fakeMedia = {
  permissions: ["camera", "microphone"],
  launchOptions: {
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  },
};

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], ...fakeMedia } },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"], ...fakeMedia },
      grep: /@mobile/,
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: "pnpm --filter @lumio/api dev",
          url: "http://localhost:3001/api/health",
          reuseExistingServer: true,
          timeout: 60_000,
        },
        {
          command: "pnpm --filter @lumio/web dev",
          url: baseURL,
          reuseExistingServer: true,
          timeout: 60_000,
        },
        // The transcription agent; its health check answers once the worker is up.
        ...(transcription
          ? [{ command: "pnpm --filter @lumio/agent dev", url: "http://localhost:8081", reuseExistingServer: true, timeout: 60_000 }]
          : []),
      ],
});
