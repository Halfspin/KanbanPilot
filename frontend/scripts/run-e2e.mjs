import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const frontendDirectory = fileURLToPath(new URL("../", import.meta.url));

export async function runE2E(args, { env = process.env, cliPath } = {}) {
  let directory;
  let result = 1;
  let interrupted = false;
  // Console Ctrl+C reaches Playwright too. Keep this process alive for its cleanup.
  const onInterrupt = () => { interrupted = true; };

  try {
    if (env.E2E_BASE_URL && env.E2E_ALLOW_BOARD_RESET !== "1") {
      throw new Error(
        "External E2E tests replace the target board. Use a disposable instance and set E2E_ALLOW_BOARD_RESET=1."
      );
    }
    const cli = cliPath ?? require.resolve("@playwright/test/cli");
    const childEnv = { ...env };
    if (!env.E2E_BASE_URL) {
      directory = await mkdtemp(join(tmpdir(), "pm-e2e-"));
      childEnv.E2E_DB_PATH = join(directory, "app.db");
      console.log(`E2E database: ${childEnv.E2E_DB_PATH}`);
    }

    process.on("SIGINT", onInterrupt);
    const child = spawn(process.execPath, [cli, "test", ...args], {
      cwd: frontendDirectory,
      env: childEnv,
      stdio: "inherit",
      shell: false,
      windowsHide: true,
    });
    result = await new Promise((done, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => done(code ?? (signal === "SIGINT" ? 130 : 1)));
    });
  } catch (failure) {
    console.error(failure instanceof Error ? failure.message : failure);
  } finally {
    if (directory) {
      try {
        await rm(directory, { recursive: true, force: true });
      } catch (failure) {
        console.error(`Could not remove E2E directory ${directory}:`, failure);
        result ||= 1;
      }
    }
    process.off("SIGINT", onInterrupt);
  }
  if (interrupted) result = 130;
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await runE2E(process.argv.slice(2));
}
