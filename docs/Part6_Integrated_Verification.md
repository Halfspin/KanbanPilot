# Part 6 integrated verification

Use only the disposable resources below. The normal `pm-app`, `pm-data`, `.env` and development databases are not test targets. Docker lifecycle commands are user-operated for this session because of the recorded WSL failures. See [Docker troubleshooting](Docker_Troubleshooting.md) before retrying a stalled command.

## Final source and local checks

The agent copies tracked source plus the Part 6 changes into `.cache/part6/source`, initializes separate Git metadata for the character-policy scan, and records file SHA-256 values in `.cache/part6/evidence/source-manifest.json`. Real `.env`, databases, caches and unrelated `.claude/` files are excluded. Base commit and results are recorded in [PLAN_V2.md](PLAN_V2.md). Later progress-only documentation updates do not alter tested application source.

Local checks use this snapshot: locked uv install/non-live pytest, clean strict npm install, units, lint, typecheck, static build, E2E infrastructure and the complete ordinary browser suite. Provider keys are blank and no env file is loaded. The documented two-terminal development setup is checked with owned processes and a separate database. Production startup scripts are parsed and executed with harmless Docker stubs for default 8080/custom 18085; native Mac/Linux execution remains unavailable on Windows.

## 1. Build the final image in PowerShell

From the project root, after local verification:

```powershell
Set-Location F:\AIProjects\vibe\pm
cmd.exe /d /c "docker build --load --pull --progress=plain -t pm-app-part6-manual-20261012:latest .cache/part6/source 2>&1" | Tee-Object .cache/part6/evidence/docker-build.log
if ($LASTEXITCODE -ne 0) { throw "Part 6 image build failed" }
docker image inspect pm-app-part6-manual-20261012:latest --format '{{.Id}} {{.Created}}'
```

The log must show the Node 24 frontend-stage versions and locked strict npm install. A `CACHED` install step does not provide fresh-install/version evidence. `--load` exports the image to the local image store for `docker run`, including with the docker-container builder. [Docker driver behavior](https://docs.docker.com/build/builders/drivers/docker-container/)

Prefer a maintained PowerShell 7 release. The command merges Docker's stdout/stderr inside `cmd.exe` before piping text to PowerShell, avoiding Windows PowerShell 5.1 formatting normal build progress as `NativeCommandError`. The following exit-code check still detects a real failed build. This was verified with harmless native-command fixtures, including a nonzero exit; no Docker command was run by the agent. [Microsoft native-command output guidance](https://learn.microsoft.com/en-us/powershell/scripting/learn/shell/running-commands)

On 12 October, the original logging command produced that error-shaped progress record, but the log completed export, naming and unpacking of the Part 6 image. Its Git warning was traced to the sandbox-owned snapshot being rejected by the user's Git process. Source identity remains recorded by the manifest; commit provenance was not captured. A global Git trust exception is unnecessary. The build selected the `docker` driver, and its npm/uv install layers were cached. The user's image inspection confirmed sha256:a81fdb6e05d1db0fd7db3a33a9e1b1286ffd2e3f1c5a2c8715f64fef5768a639, created 2026-10-12T14:03:48.4353204Z, matching the export. Fresh Node 24 install evidence and runtime checks remain pending.

## 2. Start the disposable instance

Check for name collisions first; an existing resource must be investigated rather than deleted. Confirm port 18084 is free. An absent resource produces Docker's usual not-found message.

```powershell
docker container inspect pm-app-part6-manual-20261012
docker container inspect pm-app-part6-replacement-20261012
docker volume inspect pm-data-part6-manual-20261012
Get-NetTCPConnection -State Listen -LocalPort 18084 -ErrorAction SilentlyContinue
```

When the names/port are unused:

```powershell
docker run -d --name pm-app-part6-manual-20261012 -p 127.0.0.1:18084:8000 -v pm-data-part6-manual-20261012:/app/data -e OPENROUTER_API_KEY= -e OPENAI_API_KEY= pm-app-part6-manual-20261012:latest
Invoke-RestMethod http://127.0.0.1:18084/api/health
```

After health is `ok`, the agent verifies image/mount/binding identities and records read-only normal-app/volume identities before browser testing. It compares the independent development-fixture database hash before/after tests. It does not reset or send board tests to the normal application.

The external browser command runs from `.cache/part6/source/frontend`, with exact destructive-reset opt-in for this verified disposable target only:

```powershell
$env:E2E_BASE_URL = 'http://127.0.0.1:18084'
$env:E2E_ALLOW_BOARD_RESET = '1'
try { npm run test:e2e } finally {
    Remove-Item Env:\E2E_BASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:\E2E_ALLOW_BOARD_RESET -ErrorAction SilentlyContinue
}
```

The agent runs this suite and records results with chat mocked. Do not run it against an existing development board. After the suite, the agent signs in, saves a uniquely titled sentinel and records the complete returned board in `.cache/part6/evidence/persistence-board.json`.

## 3. Replace the test container, retaining its test volume

Wait until the agent has recorded the sentinel. These commands remove only the first test container; keep its volume:

```powershell
docker stop pm-app-part6-manual-20261012
docker rm pm-app-part6-manual-20261012
Get-NetTCPConnection -State Listen -LocalPort 8080 -ErrorAction SilentlyContinue
```

If 8080 is free, use the default publishing port:

```powershell
docker run -d --name pm-app-part6-replacement-20261012 -p 127.0.0.1:8080:8000 -v pm-data-part6-manual-20261012:/app/data -e OPENROUTER_API_KEY= -e OPENAI_API_KEY= pm-app-part6-manual-20261012:latest
Invoke-RestMethod http://127.0.0.1:8080/api/health
```

If 8080 belongs to another service, preserve it and use free custom port 18085 instead. Report which port was used; record default-port live verification as unavailable when occupied.

```powershell
docker run -d --name pm-app-part6-replacement-20261012 -p 127.0.0.1:18085:8000 -v pm-data-part6-manual-20261012:/app/data -e OPENROUTER_API_KEY= -e OPENAI_API_KEY= pm-app-part6-manual-20261012:latest
Invoke-RestMethod http://127.0.0.1:18085/api/health
```

The agent verifies the replacement image, loopback binding and same test-volume mount, then signs in and reads the board **before any reset helper**. The complete board must equal the saved sentinel. This verifies startup seeding and persistence across container replacement. Do not rerun external E2E before that comparison.

## 4. Fresh Node 24 frontend-stage installation

The first final-image build reused the strict npm install layer. After persistence comparison, finish the planned clean-install check using the same final Dockerfile/source, targeting only its frontend stage under another test tag. Keep the tested runtime tag/container and its volume intact. Check that the install-test image tag is unused first:

```powershell
docker image ls --format '{{.Repository}}:{{.Tag}}' | Select-String '^pm-app-part6-install-20261012:latest$'
```

When unused, run:

```powershell
Set-Location F:\AIProjects\vibe\pm
cmd.exe /d /c "docker build --target frontend --no-cache-filter frontend --load --pull --progress=plain -t pm-app-part6-install-20261012:latest .cache/part6/source 2>&1" | Tee-Object .cache/part6/evidence/node24-install-build.log
if ($LASTEXITCODE -ne 0) { throw "Part 6 Node 24 install/build failed" }
docker image inspect pm-app-part6-install-20261012:latest --format '{{.Id}} {{.Created}}'
```

The log must show actual Node/npm versions, an uncached strict locked install and successful Next static build. The agent reviews that log and confirms manifest/lock/source agreement. The stage-only image is installation evidence; the runtime image already passed static E2E independently. No additional container is needed. [Docker stage-specific cache controls](https://docs.docker.com/reference/cli/docker/buildx/build/#ignore-build-cache-for-specific-stages---no-cache-filter)

## 5. Cleanup after comparison and installation evidence

Once verification is recorded:

```powershell
docker stop pm-app-part6-replacement-20261012
docker rm pm-app-part6-replacement-20261012
docker volume rm pm-data-part6-manual-20261012
docker image rm pm-app-part6-manual-20261012:latest
docker image rm pm-app-part6-install-20261012:latest
```

Report the output. No global prune, builder removal, production volume reset or normal-app replacement is needed. The agent stops its owned local servers and checks temporary-directory cleanup. Optional live AI checks are skipped unless deliberately selected; native platforms, terminal-interruption limits and concurrent-client/AI-intent limitations remain explicit in the plan.

## Recorded verification status (12 October 2026)

All required verification passed: 59 non-live backend tests, 85 frontend unit tests, eight isolation checks, 42 development browser tests and 42 final static-container browser tests. Lint, types, static builds, source/link/policy checks and clean strict installation passed locally and in the uncached Node 24 frontend stage. Both npm audits reported zero vulnerabilities.

The final runtime image a81fdb6e05d1db0fd7db3a33a9e1b1286ffd2e3f1c5a2c8715f64fef5768a639 passed static tests on loopback 18084. Replacement container 1ecd1daa79df2f8bb363a5e5b0d4d623b8ccc83e509055173be4b89b412b087b used the same test volume/image on loopback 8080; the complete sentinel board exactly matched before resets, with zero comparison writes, and survived reload.

The install-stage image 430d82a3c803a4a680ac734d287275f7742d58259b343f29db5f33368af78a12 passed an uncached strict install on Node 24.21.0/npm 11.19.0 and a successful static export. Its manifests, source and Node base digest matched the verified final snapshot. Normal Docker identities and both local database hashes remained unchanged through the final pre-cleanup comparison. Exact user-operated cleanup remains pending. See PLAN_V2.md for the complete evidence map and explicit optional/platform limitations.
