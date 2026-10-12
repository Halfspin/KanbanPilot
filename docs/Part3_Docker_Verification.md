# Part 3: Manual Docker verification

Local implementation/verification, the fresh Node 24 Docker build and all 30 mocked browser tests against that image passed. The user confirmed disposable-resource cleanup; Part 3 is complete. Docker lifecycle actions remain manual at the user's request. The instructions and incident history below record the verification workflow.

For Docker hangs or WSL startup failures, follow [Docker troubleshooting](Docker_Troubleshooting.md#1-first-recovery-steps): quit Docker Desktop, run `wsl --shutdown` in PowerShell, reopen Docker Desktop, and reboot the computer if recovery fails.

Use only the separate image/container and fresh test volume below. The browser suite resets this disposable board; the normal pm-app and pm-data remain outside this test. No .env or provider key is loaded.

## Build and start

Start Docker Desktop manually. From the repository root, run each command separately and continue only after it succeeds. The refreshed Node 24 image must be >=24.15.0 for current jsdom. The Dockerfile prints actual Node/npm versions and performs strict peer/engine checks during clean installation.

```powershell
Set-Location F:\AIProjects\vibe\pm
docker build --load --pull --progress=plain -t pm-app-part3-manual-20261012:latest .
```

Keep the Node/npm version and successful install/build output for the verification record. If the build fails, provide its error before continuing. A fresh build is required; retagging the previous application would test old dependencies.

If only a Docker Desktop build-details link is available, extract its final build ID and print the saved build logs without rebuilding. For the user-supplied record:

```powershell
docker buildx --builder desktop-linux history logs mnix06ljs656jg638iicdlkf7
docker image inspect pm-app-part3-manual-20261012:latest --format '{{.Id}} {{.Created}}'
```

Provide the Node/npm versions, strict installation and Next build results, final image export/load result and image ID. The Desktop link alone is not evidence of successful installation or build. [Docker build history logs](https://docs.docker.com/reference/cli/docker/buildx/history/logs/)

The explicit `--load` imports the result into Docker's local image store when a docker-container builder is used, so the later docker run can find the test tag. It does not address the reported builder-image pull stall.

Confirm that neither test resource already exists. Each inspection should report not found. If either exists, report it before reuse or removal.

```powershell
docker container inspect pm-app-part3-manual-20261012
docker volume inspect pm-data-part3-manual-20261012
```

After the successful build and missing-resource checks:

```powershell
docker run -d --name pm-app-part3-manual-20261012 -p 127.0.0.1:18084:8000 -v pm-data-part3-manual-20261012:/app/data -e OPENROUTER_API_KEY= -e OPENAI_API_KEY= pm-app-part3-manual-20261012:latest
Invoke-RestMethod http://127.0.0.1:18084/api/health
```

Report status: ok together with the build's Node/npm versions. If port 18084 is occupied, report that; do not substitute the normal app URL.

## Agent verification after readiness

Only after confirmed readiness, the agent may inspect the running test container without changing lifecycle state:

```powershell
docker inspect pm-app-part3-manual-20261012 --format '{{.State.Running}} {{.Image}} {{json .NetworkSettings.Ports}} {{json .Mounts}}'
```

Confirm its image tag/id, loopback mapping and distinct volume before opted-in external browser tests. From frontend:

```powershell
$env:E2E_BASE_URL = 'http://127.0.0.1:18084'
$env:E2E_ALLOW_BOARD_RESET = '1'
try { npm run test:e2e }
finally {
    Remove-Item Env:E2E_BASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_ALLOW_BOARD_RESET -ErrorAction SilentlyContinue
}
```

All chat responses are mocked. External mode creates no local servers/database and leaves its target running. Record the image id, build runtime and browser result in PLAN_V2.md. The Node 24 installation/build and external-container checks passed as recorded below; cleanup remains manual.

## Cleanup after testing

After the agent reports testing finished, run these commands separately:

```powershell
docker stop pm-app-part3-manual-20261012
docker rm pm-app-part3-manual-20261012
docker volume rm pm-data-part3-manual-20261012
docker image rm pm-app-part3-manual-20261012:latest
```

The volume removal deletes only disposable test data. Report cleanup complete. The agent will record that confirmation without another Docker wake-up. Deployment to the normal application remains a separate manual lifecycle step after verification.

## Build bootstrap stall (12 October 2026)

The user reported the build waiting at:

```text
#0 building with "desktop-linux" instance using docker-container driver
#1 [internal] booting buildkit
#1 pulling image moby/buildkit:buildx-stable-1
```

This identifies a stall during the selected builder's own image pull, before processing application build steps. It does not establish a frontend build failure, resource exhaustion or the cause of the registry wait. The docker-container driver starts a separate BuildKit container; the docker driver uses the engine's integrated BuildKit and loads the resulting image into the local image store. [Container driver](https://docs.docker.com/build/builders/drivers/docker-container/), [integrated driver](https://docs.docker.com/build/builders/drivers/docker/)

Cancel the stalled command with Ctrl+C, then run `docker buildx ls` and provide the output. Select an existing healthy Linux builder using the docker driver only after verifying its name/endpoint; do not create, bootstrap, delete or prune builders as a diagnostic shortcut. The build instructions above have not yet been verified on this host, and the Node 24/container checks remain pending. The agent has issued no Docker command.

The user-provided inventory showed both `default` and selected `desktop-linux` using docker-container, both inactive, with no BuildKit version/platforms reported. There is no verified integrated builder to select from that inventory. The next user-operated diagnostic is `docker pull moby/buildkit:buildx-stable-1`, which separates the builder-image download from the application build and may expose a specific registry/engine error. A successful pull would permit retrying the same builder, but is not yet evidence of a completed application build. No existing builder or cache is removed.

### Confirmed engine-startup failure

The direct pull also hung; Ctrl+C canceled it without a CLI error. Read-only inspection of saved Docker Desktop logs established why requests were waiting. Times below are Europe/Budapest (UTC+02:00), converted from the logs' UTC timestamps:

- 12 October, 10:33:27: the previous VM stopped; this alone does not identify a crash.
- 10:54:44.711: Docker's idle handler logged starting VM.
- 10:54:45.048: `wsl.exe --mount --bare --vhd ...docker_data.vhdx` failed with `Insufficient system resources exist to complete the requested service` and `Wsl/Service/AttachDisk/CreateVm/HCS/0x800705aa`.
- 10:55:14: Docker recorded an image-pull request after the failed VM startup.
- 11:31:00: Docker recorded the direct CLI image-pull request.
- 11:38:20: the current host log still reported `waiting for init control API to respond after 43m35s`, with repeated ping deadlines.

Evidence sources: today's rotated `com.docker.backend.exe.log.20261012-105545.514` and current `com.docker.backend.exe.log` under the user's Docker/log/host directory. Old dockerd/containerd logs dated January 2024 were excluded from the diagnosis. The stalled CLI output named a builder image, but the current logs establish that the engine's WSL startup had failed before application build execution. No frontend/npm/Next build step had started. This is the earlier HCS resource-allocation failure recurring; the exact exhausted resource and underlying host cause remain unknown.

Stop further pull/build retries. The user cancels pending Docker commands, quits and reopens Docker Desktop manually, then checks `docker version` after Desktop reports the engine running. A responsive Server section is required before another build attempt. No Docker/WSL process, memory/pagefile/proxy setting, builder or application resource was changed by the agent; only saved logs were read. Part 3's container verification remains pending.

### User-confirmed engine recovery

After manual Desktop recovery, the user supplied a responsive `docker version` result: client and Linux/amd64 engine 29.8.2 (API 1.56), Docker Desktop 4.94.0, containerd 2.3.6, runc 1.5.1, context desktop-linux. This confirms engine API responsiveness at that point; it does not resolve the underlying intermittent WSL allocation issue or establish a successful image build. The next step is one user-operated retry of the build command above, retaining `--pull` and explicitly using `--load`. No separate pull is required. Record any failure at its actual step before another retry. The agent issued no Docker command.

### Memory snapshot after recovery

The user asked about 36 GB shown as cached RAM. Read-only Windows measurements on 12 October showed 63.93 GiB physical RAM, about 34.5-35.1 GiB available, system commit 42.20/70.18 GiB and nonpaged pool 1.53 GiB. The Windows pagefile was system-managed, allocated 6400 MiB with 471 MiB in use at the sampled moment. The saved .wslconfig specified memory=8GB, processors=8, swap=4GB and autoMemoryReclaim=gradual; this records configured limits, not proof of their application to the current VM.

These readings show substantial physical/commit headroom at the sample time. They do not establish conditions at the earlier HCS failure or identify which resource HCS could not allocate. Cached memory includes reclaimable standby pages; its size alone is not evidence of RAM exhaustion. No cache purge, process termination, pagefile or WSL configuration change was performed. [Windows memory accounting](https://learn.microsoft.com/en-us/windows/win32/memory/memory-performance-information), [pagefile/commit guidance](https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/introduction-to-the-page-file), [WSL configuration](https://learn.microsoft.com/windows/wsl/wsl-config)

### User-confirmed reboot recovery and build reference

On 12 October, the user reported that rebooting fixed the issue for this attempt and supplied `docker-desktop://dashboard/build/desktop-linux/desktop-linux/mnix06ljs656jg638iicdlkf7` for the requested build command. This is recorded as user-confirmed recovery; the link's build status/output has not been inspected here. Saved logs, actual Node/npm versions and the loaded image ID are still needed before checking off the Docker installation/build requirement. Container startup, mocked external E2E and cleanup also remain pending. The reboot does not establish that Windows cached RAM caused the earlier HCS error. No Docker command was issued by the agent.

### Verified build output

The user's subsequent log.txt provides the saved logs and image inspection for this build. Node 24.21.0/npm 11.19.0 completed `npm ci --strict-peer-deps --engine-strict` in an uncached step: 159 packages installed, 160 audited, zero reported vulnerabilities. Next.js 16.4.0 compiled successfully, completed TypeScript checking and generated all four static pages. The fresh frontend/out was copied to the Python runtime's static directory; existing backend layers were cached.

Export, naming and unpacking completed successfully for `pm-app-part3-manual-20261012:latest`. Image inspection returned `sha256:3ce44f9fde9027c295a8f2c1d7c9d52119fceea8110f8b617870d0d9b04368e9`, created at `2026-10-12T10:05:52.689985118Z` (12:05:52 Budapest time). The Node base digest was `sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20`. The actual Node patch exceeds jsdom's 24.15.0 requirement. Manifest/lock hashes remain identical to the verified local installation.

The Docker installation/build requirement is passed. Next run the missing-container/volume inspections and start commands above, then report the health result. External-container E2E and cleanup remain pending. No rebuild or retag is needed for this evidence. The agent has issued no Docker command.

### Verified container browser suite

The user started container `5a722f5eec2cf6eb86074c454b8585c8b6a713d133d5d58173ad8da5cf42517d` and supplied health `status: ok`. Read-only inspection matched the built image ID, `127.0.0.1:18084 -> 8000/tcp`, and only `pm-data-part3-manual-20261012:/app/data`. Container and volume creation occurred at 10:24 UTC / 12:24 Budapest time on 12 October. Both provider keys were explicitly empty.

The external suite ran at 12:25 Budapest time and passed all 30 Chromium tests in 18.7 seconds with exact reset opt-in, no skips/failures/flaky results and mocked chat. It created no development servers or local test database and left the target running. The normal app/container volume was outside the suite. Evidence: `.cache/part3/docker-e2e/results.json` and `inspection.json`. Only read-only Docker inspection was performed by the agent, after readiness; lifecycle actions remain user-operated.

All required tests passed; cleanup was subsequently completed as recorded below.

### User-confirmed cleanup

On 12 October, the user supplied successful output for stopping and removing `pm-app-part3-manual-20261012`, removing `pm-data-part3-manual-20261012`, and untagging/deleting the test image `sha256:3ce44f9fde9027c295a8f2c1d7c9d52119fceea8110f8b617870d0d9b04368e9`. This matches the inspected and tested image. Cleanup is recorded from the user's command output without another Docker request. Part 3 is complete; the normal application's deployment remains separate.
