import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// The servers read the root .env themselves; tests need it to know whether transcription is configured.
const envFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}
const aiEnabled = process.env.AI_ENABLED === "true" || process.env.AI_ENABLED === "1";
const transcription = aiEnabled && process.env.STT_PROVIDER === "openai-compatible";

const webPort = Number(process.env.E2E_WEB_PORT ?? 5173);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${webPort}`;

/** For a trial of the production stack with its own certificates (docs/deployment.md). */
const ignoreCertificates = process.env.E2E_IGNORE_HTTPS_ERRORS === "true";

/** Chromium with fake camera and microphone, so calls run without hardware or permission prompts. */
const fakeMedia = {
  permissions: ["camera", "microphone"],
  launchOptions: {
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"].concat(
      // TURN over TLS checks certificates apart from the page, so the page setting below does not cover it.
      ignoreCertificates ? ["--ignore-certificate-errors"] : [],
    ),
  },
};

/**
 * A cold start is slow on a laptop: Vite alone took 62 s once, so the servers get three minutes. Playwright
 * has no limit on a click or a page load unless one is set, so a missing element (a recording that failed to
 * start, say) hung a test until its own limit, up to 35 minutes. These fail it in seconds instead.
 */
const SERVER_START_MS = 180_000;
const ACTION_MS = 30_000;
const NAVIGATION_MS = 60_000;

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
    ignoreHTTPSErrors: ignoreCertificates,
    actionTimeout: ACTION_MS,
    navigationTimeout: NAVIGATION_MS,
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
          timeout: SERVER_START_MS,
        },
        {
          command: "pnpm --filter @lumio/web dev",
          url: baseURL,
          reuseExistingServer: true,
          timeout: SERVER_START_MS,
        },
        // The transcription agent; its health check answers once the worker is up.
        ...(transcription
          ? [{ command: "pnpm --filter @lumio/agent dev", url: "http://localhost:8081", reuseExistingServer: true, timeout: SERVER_START_MS }]
          : []),
      ],
});
