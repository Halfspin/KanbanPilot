import { defineConfig, devices } from "@playwright/test";

// Set E2E_BASE_URL (e.g. http://localhost:8080) to test a running container
// instead of starting the dev server and backend.
const baseURL = process.env.E2E_BASE_URL;
const backendPort = 8001;

export default defineConfig({
  testDir: "./tests",
  // All tests share the single `user` board, so they must not run concurrently.
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: baseURL ?? "http://127.0.0.1:3000",
    trace: "retain-on-failure",
  },
  webServer: baseURL
    ? undefined
    : [
        {
          command: `uv run --directory ../backend uvicorn app.main:app --port ${backendPort}`,
          url: `http://127.0.0.1:${backendPort}/api/health`,
          reuseExistingServer: true,
          timeout: 120_000,
        },
        {
          command: "npm run dev -- --hostname 127.0.0.1 --port 3000",
          url: "http://127.0.0.1:3000",
          env: { BACKEND_URL: `http://127.0.0.1:${backendPort}` },
          reuseExistingServer: true,
          timeout: 120_000,
        },
      ],
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
