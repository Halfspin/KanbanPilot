# Part 2: Manual Docker verification

Application changes and local verification are ready. The remaining integration check uses a fresh image of the current source, served as static files by FastAPI. Docker lifecycle operations remain manual at the user's request.

Verification update, 11 October 2026: the user built and started the test instance, and all 30 external Chromium tests passed in 19.6 seconds. Inspection confirmed the loopback mapping and separate volume below. Image: `sha256:59b55e20acaacc6736efb0773ca7e67871720976cc71b596958d02cb6900debb`. The user subsequently confirmed cleanup of the test container, volume and image. Part 2 is complete; instructions below are retained as the procedure used. The agent issued no further Docker command after cleanup confirmation.

The test image and container have the same name. Their own volume contains disposable test data. The browser suite resets that board; keep the normal `pm-app` container and `pm-data` volume outside this test. No provider keys or `.env` are loaded.

## Build and start

Start Docker Desktop manually. Run these commands in PowerShell from the repository root, one at a time. Continue only after each preceding command succeeds. A build is needed because Part 2 changed the application; tagging the previous image would test old code.

```powershell
Set-Location F:\AIProjects\vibe\pm
docker build -t pm-app-part2-manual-20261011:latest .
```

Before creating the test instance, confirm that these resources do not exist. Both inspections should report not found. If either exists, report that before reusing or removing it.

```powershell
docker container inspect pm-app-part2-manual-20261011
docker volume inspect pm-data-part2-manual-20261011
```

Create the isolated test container after the successful build and missing-resource checks:

```powershell
docker run -d --name pm-app-part2-manual-20261011 -p 127.0.0.1:18084:8000 -v pm-data-part2-manual-20261011:/app/data -e OPENROUTER_API_KEY= -e OPENAI_API_KEY= pm-app-part2-manual-20261011:latest
Invoke-RestMethod http://127.0.0.1:18084/api/health
```

Report `status: ok` to the agent. If a command fails, provide its error before continuing. If port 18084 is occupied, report that; do not substitute the real application URL.

## Agent verification after readiness

Only after the user confirms readiness, inspect the running container's image, loopback mapping and test volume. Do not invoke Docker while it is stopped or idle and do not change lifecycle state.

```powershell
docker inspect pm-app-part2-manual-20261011 --format '{{.State.Running}} {{.Image}} {{json .NetworkSettings.Ports}} {{json .Mounts}}'
```

From `frontend/`, run the complete browser suite against this opted-in disposable instance:

```powershell
$env:E2E_BASE_URL = 'http://127.0.0.1:18084'
$env:E2E_ALLOW_BOARD_RESET = '1'
try { npm run test:e2e }
finally {
    Remove-Item Env:E2E_BASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_ALLOW_BOARD_RESET -ErrorAction SilentlyContinue
}
```

Record the image id, tests and cleanup confirmation in `PLAN_V2.md`. External mode starts no development servers; all chat responses remain mocked. Do not mark Part 2 complete until this check passes.

## Cleanup after the agent finishes testing

The user runs these commands one at a time after the agent reports that testing has finished:

```powershell
docker stop pm-app-part2-manual-20261011
docker rm pm-app-part2-manual-20261011
docker volume rm pm-data-part2-manual-20261011
docker image rm pm-app-part2-manual-20261011:latest
```

The volume removal deletes only disposable test data. Report when cleanup is complete. Deploying the verified image to the normal `pm-app` instance is a separate manual lifecycle step after successful testing.
