# Scripts

Start and stop the app's Docker container (image and container both named `pm-app`, host port 8080, container port 8000).

- `start.sh` / `stop.sh` - Mac and Linux
- `start.ps1` / `stop.ps1` - Windows (PowerShell)

Start builds the image from the root `Dockerfile`, replaces any existing container, and runs it with `--env-file .env` and the named volume `pm-data` mounted at `/app/data` (the SQLite database). Set `PORT` to publish on a host port other than 8080. Stop removes the container; the volume and its data are kept (`docker volume rm pm-data` resets the database).
