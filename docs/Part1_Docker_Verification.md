# Part 1: Manual Docker verification

Docker lifecycle operations are manual for this session, following the user's request after the WSL startup failures. The agent must ask the user to start, stop, rebuild or remove Docker resources. Avoid Docker commands while its engine is stopped or idle; even a build request can trigger the failing wake-up.

Container names and image references are independent. Matching names are valid, but a mismatch does not explain the recorded WSL VM-creation error. [Docker container identification](https://docs.docker.com/engine/containers/run/#container-identification)

The remaining Part 1 check needs a disposable container with its own database. Browser tests replace its board. Keep the normal `pm-app` container and `pm-data` volume out of this test.

## Start the disposable instance

Start Docker Desktop manually and confirm that it is healthy. These steps create a second instance on port 18084; the existing `pm-app` at port 8080 remains the normal app. They reuse its image through a separate tag; there is no image build or provider `.env` load. The test image and container share the same name.

First confirm that the test container and volume do not already exist. A not-found error is expected for these two checks; if either exists, stop and tell the agent before proceeding.

```powershell
docker container inspect pm-app-part1-manual-20261011
docker volume inspect pm-data-part1-manual-20261011
```

After both checks report not found, continue with the following commands one at a time. Stop if either of these creation commands fails. The `docker run` command creates the previously missing test container and its database volume on the custom loopback port:

```powershell
docker image tag pm-app:latest pm-app-part1-manual-20261011:latest
docker run -d --name pm-app-part1-manual-20261011 -p 127.0.0.1:18084:8000 -v pm-data-part1-manual-20261011:/app/data -e OPENROUTER_API_KEY= -e OPENAI_API_KEY= pm-app-part1-manual-20261011:latest
```

Open `http://127.0.0.1:18084/api/health`. When it returns `{"status":"ok"}`, tell the agent that the disposable instance is ready. If port 18084 is already occupied, stop and report that rather than changing the mapping silently.

## Agent validation

After the user confirms readiness, the agent can inspect the running container's image id, loopback port mapping and mounted test volume, then run the opted-in browser suite. Start no local E2E servers, allocate no local E2E database and make no live AI requests. Do not change Docker lifecycle state.

```powershell
docker inspect pm-app-part1-manual-20261011 --format '{{.State.Running}} {{.Image}} {{json .NetworkSettings.Ports}} {{json .Mounts}}'
```

From `frontend/`, the agent runs:

```powershell
$env:E2E_BASE_URL = 'http://127.0.0.1:18084'
$env:E2E_ALLOW_BOARD_RESET = '1'
try { npm run test:e2e }
finally {
    Remove-Item Env:E2E_BASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_ALLOW_BOARD_RESET -ErrorAction SilentlyContinue
}
```

Record the actual image id and results. This verifies the existing image's runtime behavior; it is not a fresh Docker build of the current working tree. The current source's local static build has already passed. Default/custom production script arguments have already passed harmless stub checks.

## Stop and remove after validation

Wait for the agent to report that validation has finished. The user then runs these commands one at a time:

```powershell
docker stop pm-app-part1-manual-20261011
docker rm pm-app-part1-manual-20261011
docker volume rm pm-data-part1-manual-20261011
docker image rm pm-app-part1-manual-20261011:latest
```

The volume deletion removes only the test board. Removing the test tag leaves the `pm-app:latest` tag intact. Tell the agent when cleanup is finished so the outstanding checks can be recorded accurately.
