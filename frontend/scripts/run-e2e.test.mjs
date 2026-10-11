import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, watch } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runE2E } from "./run-e2e.mjs";

const frontendDirectory = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const fakeCli = `
import { existsSync, readdirSync, readFileSync, renameSync, watch, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const external = Boolean(process.env.E2E_BASE_URL);
const databasePath = process.env.E2E_DB_PATH ?? null;
const reportPath = process.env.RUNNER_TEST_REPORT;
const allocationRoot = process.env.RUNNER_TEST_ALLOCATION_ROOT;
const report = {
  phase: "started",
  args: process.argv.slice(2),
  cwd: process.cwd(),
  databasePath,
  inheritedDatabasePath: process.env.DB_PATH ?? null,
  allocatedDirectories: readdirSync(allocationRoot),
};

function reportProgress() {
  writeFileSync(reportPath + ".tmp", JSON.stringify(report));
  renameSync(reportPath + ".tmp", reportPath);
}

if (!external) writeFileSync(databasePath, "disposable fake database");
reportProgress();

const releasePath = process.env.RUNNER_TEST_RELEASE;
if (releasePath) {
  await new Promise((resolve) => {
    const watcher = watch(dirname(releasePath), check);
    function check() {
      if (existsSync(releasePath)) {
        watcher.close();
        resolve();
      }
    }
    check();
  });
}

report.phase = "finished";
report.directoriesAtTeardown = readdirSync(allocationRoot);
if (!external) {
  report.directoryExistsAtTeardown = existsSync(dirname(databasePath));
  report.databaseAtTeardown = readFileSync(databasePath, "utf8");
}
reportProgress();
process.exitCode = Number(process.env.RUNNER_TEST_EXIT_CODE ?? "0");
`;

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "pm-e2e-runner-tests-"));
  const allocationRoot = join(directory, "allocated runs with spaces");
  await mkdir(allocationRoot);
  const cliPath = join(directory, "fake CLI with spaces.mjs");
  await writeFile(cliPath, fakeCli);

  const tempVariable = process.platform === "win32" ? "TEMP" : "TMPDIR";
  const previousTemp = process.env[tempVariable];
  process.env[tempVariable] = allocationRoot;
  t.after(async () => {
    if (previousTemp === undefined) delete process.env[tempVariable];
    else process.env[tempVariable] = previousTemp;
    assert.ok(isAbsolute(directory));
    await rm(directory, { recursive: true, force: true });
  });

  return {
    directory,
    allocationRoot,
    cliPath,
    reportPath: join(directory, "child-report.json"),
    releasePath: join(directory, "release-child"),
  };
}

function environment(current, overrides = {}) {
  const env = { ...process.env };
  delete env.E2E_BASE_URL;
  delete env.E2E_ALLOW_BOARD_RESET;
  delete env.E2E_DB_PATH;
  delete env.DB_PATH;
  return {
    ...env,
    RUNNER_TEST_REPORT: current.reportPath,
    RUNNER_TEST_ALLOCATION_ROOT: current.allocationRoot,
    ...overrides,
  };
}

async function report(current) {
  return JSON.parse(await readFile(current.reportPath, "utf8"));
}

function waitForFile(path) {
  return new Promise((resolve, reject) => {
    const watcher = watch(dirname(path), check);
    const timer = setTimeout(() => {
      watcher.close();
      reject(new Error(`Child did not create ${path}`));
    }, 5000);
    function check() {
      if (existsSync(path)) {
        clearTimeout(timer);
        watcher.close();
        resolve();
      }
    }
    watcher.on("error", (error) => {
      clearTimeout(timer);
      watcher.close();
      reject(error);
    });
    check();
  });
}

test("ordinary invocation isolates its database and forwards literal arguments", async (t) => {
  const current = await fixture(t);
  const inheritedDatabase = join(current.directory, "development fixture.db");
  const inheritedE2EDatabase = join(current.directory, "inherited E2E fixture.db");
  await writeFile(inheritedDatabase, "development sentinel");
  await writeFile(inheritedE2EDatabase, "inherited E2E sentinel");
  const env = environment(current, {
    DB_PATH: inheritedDatabase,
    E2E_DB_PATH: inheritedE2EDatabase,
    E2E_BASE_URL: "",
    E2E_ALLOW_BOARD_RESET: "1",
  });
  const args = ["-g", "adds a card", "--output", "results with spaces", 'quote " and $ literal'];

  assert.equal(await runE2E(args, { env, cliPath: current.cliPath }), 0);

  const observed = await report(current);
  assert.deepEqual(observed.args, ["test", ...args]);
  assert.equal(observed.cwd, frontendDirectory.replace(/[\\/]$/, ""));
  assert.ok(isAbsolute(observed.databasePath));
  assert.equal(basename(observed.databasePath), "app.db");
  assert.equal(dirname(dirname(observed.databasePath)), current.allocationRoot);
  assert.deepEqual(observed.allocatedDirectories, [basename(dirname(observed.databasePath))]);
  assert.equal(observed.directoryExistsAtTeardown, true);
  assert.equal(observed.databaseAtTeardown, "disposable fake database");
  assert.equal(observed.inheritedDatabasePath, inheritedDatabase);
  assert.equal(env.E2E_DB_PATH, inheritedE2EDatabase);
  assert.equal(await readFile(inheritedDatabase, "utf8"), "development sentinel");
  assert.equal(await readFile(inheritedE2EDatabase, "utf8"), "inherited E2E sentinel");
  assert.deepEqual(await readdir(current.allocationRoot), []);
});

test("successive invocations use distinct directories and preserve failure exit codes", async (t) => {
  const current = await fixture(t);
  const databasePaths = [];
  for (const exitCode of [0, 23]) {
    const env = environment(current, { RUNNER_TEST_EXIT_CODE: String(exitCode) });
    assert.equal(await runE2E([], { env, cliPath: current.cliPath }), exitCode);
    const observed = await report(current);
    databasePaths.push(observed.databasePath);
    assert.equal(observed.phase, "finished");
    assert.equal(observed.directoryExistsAtTeardown, true);
    assert.equal(observed.allocatedDirectories.length, 1);
    assert.equal(observed.directoriesAtTeardown.length, 1);
    assert.deepEqual(await readdir(current.allocationRoot), []);
    assert.equal(existsSync(dirname(observed.databasePath)), false);
  }
  assert.notEqual(databasePaths[0], databasePaths[1]);
});

for (const exitCode of [0, 19]) {
  test(`cleanup waits for pending child teardown on exit ${exitCode}`, async (t) => {
    const current = await fixture(t);
    const env = environment(current, {
      RUNNER_TEST_EXIT_CODE: String(exitCode),
      RUNNER_TEST_RELEASE: current.releasePath,
    });
    const childStarted = waitForFile(current.reportPath);
    const running = runE2E([], { env, cliPath: current.cliPath });
    let result;
    try {
      await childStarted;
      const observed = await report(current);
      assert.equal(observed.phase, "started");
      assert.equal(existsSync(observed.databasePath), true);
      assert.deepEqual(await readdir(current.allocationRoot), observed.allocatedDirectories);
    } finally {
      await writeFile(current.releasePath, "finish teardown");
      result = await running;
    }
    assert.equal(result, exitCode);
    const observed = await report(current);
    assert.equal(observed.phase, "finished");
    assert.equal(observed.directoryExistsAtTeardown, true);
    assert.deepEqual(await readdir(current.allocationRoot), []);
  });
}

test("CLI startup failure removes the owned temporary directory", async (t) => {
  const current = await fixture(t);
  const result = await runE2E([], {
    env: environment(current),
    cliPath: join(current.directory, "missing CLI.mjs"),
  });
  assert.notEqual(result, 0);
  assert.equal(existsSync(current.reportPath), false);
  assert.deepEqual(await readdir(current.allocationRoot), []);
});

test("external targets require exact opt-in before the CLI is invoked", async (t) => {
  const current = await fixture(t);
  for (const optIn of [undefined, "", "true", "01", "1 "]) {
    const env = environment(current, { E2E_BASE_URL: "http://127.0.0.1:9" });
    if (optIn !== undefined) env.E2E_ALLOW_BOARD_RESET = optIn;
    assert.notEqual(await runE2E([], { env, cliPath: current.cliPath }), 0);
    assert.equal(existsSync(current.reportPath), false);
    assert.deepEqual(await readdir(current.allocationRoot), []);
  }
});

test("opted-in external mode allocates nothing and leaves external resources alone", async (t) => {
  const current = await fixture(t);
  const externalDatabase = join(current.directory, "external fixture.db");
  await writeFile(externalDatabase, "external sentinel");
  const env = environment(current, {
    E2E_BASE_URL: "http://127.0.0.1:9",
    E2E_ALLOW_BOARD_RESET: "1",
    E2E_DB_PATH: externalDatabase,
    DB_PATH: externalDatabase,
  });

  assert.equal(await runE2E(["-g", "external fixture"], { env, cliPath: current.cliPath }), 0);

  const observed = await report(current);
  assert.deepEqual(observed.args, ["test", "-g", "external fixture"]);
  assert.deepEqual(observed.allocatedDirectories, []);
  assert.deepEqual(observed.directoriesAtTeardown, []);
  assert.deepEqual(await readdir(current.allocationRoot), []);
  assert.equal(await readFile(externalDatabase, "utf8"), "external sentinel");
});

test("the real configuration rejects unsafe direct CLI invocations", async (t) => {
  const current = await fixture(t);
  const cli = require.resolve("@playwright/test/cli");
  const cases = [
    { overrides: {}, message: /absolute E2E_DB_PATH is required/ },
    { overrides: { E2E_DB_PATH: "relative.db" }, message: /absolute E2E_DB_PATH is required/ },
    ...[undefined, "0", "true"].map((consent) => ({
      overrides: {
        E2E_BASE_URL: "http://127.0.0.1:9",
        ...(consent === undefined ? {} : { E2E_ALLOW_BOARD_RESET: consent }),
      },
      message: /E2E_ALLOW_BOARD_RESET=1/,
    })),
  ];
  for (const { overrides, message } of cases) {
    // Listing loads configuration without starting servers or running test bodies.
    const child = spawnSync(process.execPath, [cli, "test", "--list"], {
      cwd: frontendDirectory,
      env: environment(current, overrides),
      encoding: "utf8",
      shell: false,
      windowsHide: true,
      timeout: 15_000,
    });
    assert.equal(child.error, undefined);
    assert.equal(child.status, 1);
    assert.match(child.stdout + child.stderr, message);
    // Playwright may create its own transform cache while loading configuration.
    const runDirectories = (await readdir(current.allocationRoot))
      .filter((name) => name.startsWith("pm-e2e-"));
    assert.deepEqual(runDirectories, []);
  }
});
