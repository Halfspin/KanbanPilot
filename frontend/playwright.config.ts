import { defineConfig, devices } from "@playwright/test";
import { isAbsolute, resolve } from "node:path";

// External tests intentionally reset a disposable target's board.
const baseURL = process.env.E2E_BASE_URL || undefined;
const testDb = process.env.E2E_DB_PATH;
const backendPort = 8001;

if (baseURL && process.env.E2E_ALLOW_BOARD_RESET !== "1") {
  throw new Error(
    "External E2E tests replace the target board. Use a disposable instance and set E2E_ALLOW_BOARD_RESET=1."
  );
}
if (!baseURL && (!testDb || !isAbsolute(testDb))) {
  throw new Error("Run isolated E2E tests with npm run test:e2e; an absolute E2E_DB_PATH is required.");
}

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
          command: `uv run --no-env-file uvicorn app.main:app --host 127.0.0.1 --port ${backendPort}`,
          cwd: resolve(__dirname, "../backend"),
          url: `http://127.0.0.1:${backendPort}/api/health`,
          env: { DB_PATH: testDb!, OPENROUTER_API_KEY: "", OPENAI_API_KEY: "" },
          reuseExistingServer: false,
          timeout: 120_000,
        },
        {
          command: "npm run dev -- --hostname 127.0.0.1 --port 3000",
          cwd: __dirname,
          url: "http://127.0.0.1:3000",
          env: { BACKEND_URL: `http://127.0.0.1:${backendPort}` },
          reuseExistingServer: false,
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
