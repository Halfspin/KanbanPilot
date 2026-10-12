# Scripts

Start and stop the app's Docker container (image and container both named `pm-app`, host port 8080, container port 8000). The published port binds to `127.0.0.1`, so the app is accessible from the local host.

- `start.sh` / `stop.sh` - Mac and Linux
- `start.ps1` / `stop.ps1` - Windows (PowerShell)

Start builds and loads the image from the root `Dockerfile` using `--load`, replaces the `pm-app` container, and runs it with `--env-file .env` and volume `pm-data` mounted at `/app/data`. The env file must exist; an empty `OPENROUTER_API_KEY=` permits board/authentication use without live chat. Set `PORT` for another host port; custom ports also bind to `127.0.0.1`. Keep uvicorn listening on `0.0.0.0` inside the container. Stop removes the container and retains its volume/data.

Verify argument construction with a temporary Docker stub. Use separately named test containers and volumes for live checks; the production start/stop scripts replace or remove `pm-app`.
See `docs/Part6_Integrated_Verification.md` for final manual container checks. Parsing/stubs on Windows do not establish native Mac/Linux runtime success.
