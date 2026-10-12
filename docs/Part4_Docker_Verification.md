# Part 4: Manual Docker verification

Local verification passed: 59 non-live backend tests and all 30 isolated development browser tests. Fresh Python 3.13.16 Docker verification also passed six API checks and all 30 static-container browser tests. The user confirmed disposable-resource cleanup; Part 4 is complete. This document records the disposable-resource workflow. Docker lifecycle commands are run manually by the user; the agent waits for confirmed readiness before read-only inspection and API/browser tests. No .env or provider key is loaded.

If Docker hangs or WSL startup fails, follow [Docker troubleshooting](Docker_Troubleshooting.md#1-first-recovery-steps). Cancel the hung command, quit Desktop, run `wsl --shutdown` in PowerShell, then reboot if recovery fails. Repeated successful API responses alone do not establish build readiness.

## Build

From the repository root, run:

```powershell
Set-Location F:\AIProjects\vibe\pm
docker build --load --pull --progress=plain -t pm-app-part4-manual-20261012:latest .
docker image inspect pm-app-part4-manual-20261012:latest --format '{{.Id}} {{.Created}}'
```

Keep the successful final build/export result and image ID. Frontend dependency/build layers may be cached because Part 4 did not change them; the backend app copy must include the changed files and new text_policy.py. Do not retag the old Part 3 image as a substitute.

## Start a disposable instance

Inspect these resources before creating them. Both should report not found. If either exists, report its output before reuse or removal:

```powershell
docker container inspect pm-app-part4-manual-20261012
docker volume inspect pm-data-part4-manual-20261012
```

After a successful build and missing-resource checks, run each command separately:

```powershell
docker run -d --name pm-app-part4-manual-20261012 -p 127.0.0.1:18084:8000 -v pm-data-part4-manual-20261012:/app/data -e OPENROUTER_API_KEY= -e OPENAI_API_KEY= pm-app-part4-manual-20261012:latest
Invoke-RestMethod http://127.0.0.1:18084/api/health
docker exec pm-app-part4-manual-20261012 /app/.venv/bin/python --version
```

Report `status: ok`, the Python version and the built image ID. If port 18084 is occupied, report that rather than substituting the normal app URL. Leave the test container running until verification finishes.

## Agent verification after readiness

Read-only Docker inspection verifies the exact image ID, loopback port 18084, the fresh distinct volume mounted at /app/data and empty provider-key overrides. Never target normal pm-app, pm-data or a development database.

Use HTTP checks against this verified disposable instance to confirm:

- Login, session inspection, board GET/PUT and logout work without AI configuration.
- An otherwise valid card whose id equals a column id produces PUT 422 and leaves the stored board unchanged.
- A valid distinct-id board persists, including an empty board with all fixed columns retained.
- A real backend chat request without an OpenRouter key returns the supported friendly reply with board: null and preserves stored data. The verified guard prevents SDK construction/provider activity.

The full mocked backend suite already covers AI collisions, reply character filtering, allowed user content, final-card conversion/persistence, explicit configured keys and both missing/empty key cases with a dummy fallback key. These checks remain separate from browser chat interception; no live-model behavior is claimed.

From frontend, run the complete external browser suite only after isolation is verified:

```powershell
$env:E2E_BASE_URL = 'http://127.0.0.1:18084'
$env:E2E_ALLOW_BOARD_RESET = '1'
try { npm run test:e2e }
finally {
    Remove-Item Env:E2E_BASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_ALLOW_BOARD_RESET -ErrorAction SilentlyContinue
}
```

This deliberately resets the disposable board, mocks all chat responses and starts no development servers or local E2E database. Record API results, all 30 browser outcomes, Python/image identity and any limitation under Part 4 in PLAN_V2.md.

## Cleanup after testing

After the agent reports verification finished, run these separately:

```powershell
docker stop pm-app-part4-manual-20261012
docker rm pm-app-part4-manual-20261012
docker volume rm pm-data-part4-manual-20261012
docker image rm pm-app-part4-manual-20261012:latest
```

Volume removal deletes only disposable test data. Send the cleanup output; the agent records it without another Docker request. Normal application deployment remains a separate manual step.

## Current status

The user supplied image inspection confirming `pm-app-part4-manual-20261012:latest` as `sha256:bf7d07dfd47dcaac2ab168c3773415ca6ed24489731941b28d0589461ffe55fd`, created at `2026-10-12T12:17:01.6187009Z` (14:17:01 Budapest time). Full build output was not supplied; the actual image was verified through running-container inspection and the passing runtime checks below. Cleanup was confirmed by the user. The optional live final-card test was excluded alongside the other live tests; no real provider key was used.

### Verified runtime

The user started container `691c37a22d4e126dc6adac29d699076f7a40213c3a1ee1e44334b00205b1689b`, confirmed health and reported Python 3.13.16. Inspection matched the exact built image, loopback port 18084, the sole distinct test-volume mount and empty provider keys. Container/volume creation was 12 October at 12:18:54 UTC / 14:18:54 Budapest time.

All six API checks passed: health/login/session/board access without AI configuration; colliding-id PUT rejection with unchanged stored data; valid distinct-id persistence preserving user content; friendly empty-key chat failure with unchanged board; an empty board with fixed columns; and original-board restoration/logout. The saved backend log identified the new guard's `ValueError: OPENROUTER_API_KEY is not set`. It was the deliberately tested failure, not a container crash.

The complete external browser suite passed all 30 Chromium tests in 18.8 seconds, with no failures, skips or flaky results. Browser chat was mocked. Only the deliberately selected disposable board was reset; no development services or local E2E database were created. Evidence is in `.cache/part4/docker-e2e/`.

All required verification passed. The agent performed only read-only Docker inspection/log reads; lifecycle actions remained manual.

### User-confirmed cleanup

On 12 October, the user supplied successful output for stopping/removing `pm-app-part4-manual-20261012`, removing `pm-data-part4-manual-20261012`, and untagging/deleting `sha256:bf7d07dfd47dcaac2ab168c3773415ca6ed24489731941b28d0589461ffe55fd`. This matches the tested image. Cleanup is recorded from the user's output without another Docker request. Part 4 is complete. Normal application deployment remains separate.
