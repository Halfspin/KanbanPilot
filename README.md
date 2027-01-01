# Kanban Pilot V2.0

A local Kanban board with sign-in, fixed renameable columns, card creation/editing/deletion, mouse and keyboard movement, and an AI chat sidebar. Chat can create, edit, move and delete cards.

## Run

Requires Docker. Create a root `.env` containing `OPENROUTER_API_KEY=<your key>` for OpenRouter chat, or `OPENROUTER_API_KEY=` for board-only use. Builds download packages and Google Fonts.

From the project root:

```powershell
.\scripts\start.ps1   # Windows
.\scripts\stop.ps1
```

```sh
./scripts/start.sh    # Mac / Linux
./scripts/stop.sh
```

Open [localhost:8080](http://localhost:8080) and sign in with **user / password**. Set `PORT` before starting to change the host port; publishing binds to `127.0.0.1`. Start replaces container `pm-app`; stop retains the database volume `pm-data`.

See [development setup](frontend/README.md), [isolated verification](docs/Part6_Integrated_Verification.md) and [Docker troubleshooting](docs/Docker_Troubleshooting.md).
