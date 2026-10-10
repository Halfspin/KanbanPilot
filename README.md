# Kanban Studio

Project management app with a Kanban board and AI chat. Runs locally in Docker.

## Run

Requires Docker and a `.env` file in the project root containing `OPENROUTER_API_KEY`.

```bash
./scripts/start.sh      # Mac / Linux
./scripts/stop.sh
```

```powershell
.\scripts\start.ps1     # Windows
.\scripts\stop.ps1
```

Then open http://localhost:8000. Set the `PORT` environment variable to use a different host port.
