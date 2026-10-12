# Part 5: Manual Docker verification

Part 5 is complete. Local unit, geometry and browser checks are recorded in PLAN_V2.md. The user built image sha256:008b515fd2c28d8e2c47c7b1a09ad7e4de3db726cbe20d574af09eba46632649, created at 2026-10-12T12:54:20.4501328Z, and started the disposable container. Read-only inspection confirmed the exact image, loopback port, fresh test-only volume and empty provider overrides. All 42 static-container browser tests passed in 27.3 seconds, with cancellation/chat/logout drag restarts also passing four repetitions each. The user confirmed removal of the container, volume and exact tested image. No Docker request was issued afterward. Docker lifecycle commands were run manually by the user; the workflow below records readiness, verification and cleanup. No .env or provider key was loaded.

If Docker or WSL hangs, follow [Docker_Troubleshooting.md](Docker_Troubleshooting.md). Do not run overlapping builds or use the normal pm-app container/pm-data volume.

## Build the changed static frontend

Run from the project root, then report the image ID and creation time:

```powershell
Set-Location F:\AIProjects\vibe\pm
docker build --load --pull --progress=plain -t pm-app-part5-manual-20261012:latest .
docker image inspect pm-app-part5-manual-20261012:latest --format '{{.Id}} {{.Created}}'
```

The frontend export must include Part 5's sensor, activator refs and keyboard coordinate helper. An earlier Part 4 image cannot verify the changed browser behavior.

## Start a disposable instance

First inspect the names below. Both should report not found; if either exists, report it before reuse or removal:

```powershell
docker container inspect pm-app-part5-manual-20261012
docker volume inspect pm-data-part5-manual-20261012
```

After the build and missing-resource checks, run these separately:

```powershell
docker run -d --name pm-app-part5-manual-20261012 -p 127.0.0.1:18084:8000 -v pm-data-part5-manual-20261012:/app/data -e OPENROUTER_API_KEY= -e OPENAI_API_KEY= pm-app-part5-manual-20261012:latest
Invoke-RestMethod http://127.0.0.1:18084/api/health
```

Report status: ok and leave this container running for verification. If port 18084 is occupied, report that instead of substituting the normal application URL.

## Verification after confirmed readiness

Read-only inspection must match the supplied image ID, loopback port 18084, only pm-data-part5-manual-20261012 at /app/data, and empty provider-key overrides. Then run the full external Chromium suite from frontend with deliberate reset opt-in:

```powershell
$env:E2E_BASE_URL = 'http://127.0.0.1:18084'
$env:E2E_ALLOW_BOARD_RESET = '1'
try { npm run test:e2e }
finally {
    Remove-Item Env:E2E_BASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_ALLOW_BOARD_RESET -ErrorAction SilentlyContinue
}
```

The suite intentionally resets this disposable board. It starts no development servers, allocates no local test database and mocks every chat request. Record all 42 browser outcomes and the image/runtime identity in Part 5 of PLAN_V2.md. Keyboard checks cover exact reorder/move payloads and reload persistence, populated and empty targets, scrolling, focus after remount/cancel, nested buttons/forms, both chat/logout lock phases and invalidated late drops. The existing pointer/auth/CRUD/reliability checks remain included.

This Part 5 browser check does not replace Part 6's final integrated verification and container-replacement persistence check.

## Cleanup after verification

After the agent reports verification finished, run these separately and report the output:

```powershell
docker stop pm-app-part5-manual-20261012
docker rm pm-app-part5-manual-20261012
docker volume rm pm-data-part5-manual-20261012
docker image rm pm-app-part5-manual-20261012:latest
```

Remove only these disposable resources. Cleanup is recorded from the user's confirmation; the agent will not wake Docker afterward just to repeat it.
