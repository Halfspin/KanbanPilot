# Scripts

Start and stop the app's Docker container (image and container both named `pm-app`, port 8000).

- `start.sh` / `stop.sh` - Mac and Linux
- `start.ps1` / `stop.ps1` - Windows (PowerShell)

Start builds the image from the root `Dockerfile`, replaces any existing container, and runs it with `--env-file .env`. Set `PORT` to publish on a host port other than 8000. Stop removes the container.
