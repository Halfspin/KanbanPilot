# Kanban Pilot frontend

## Development

Requires Node.js 24 or later and uv with Python 3.13 or later. Open two terminals at the project root.

Backend terminal:

```sh
cd backend
uv sync --locked
uv run --locked --no-env-file uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Frontend terminal:

```sh
cd frontend
npm ci --strict-peer-deps --engine-strict
npm run dev -- --hostname 127.0.0.1 --port 3000
```

Open [127.0.0.1:3000](http://127.0.0.1:3000) and sign in with **user / password**. Next.js development rewrites `/api/*` to FastAPI on `127.0.0.1:8000`; set `BACKEND_URL` in the frontend terminal for another API address. Backend data defaults to `backend/data/app.db`; set `DB_PATH` in the backend terminal to use a disposable database.

If port 8000 is occupied, leave its service running and choose a free port. For example, from the respective directories in PowerShell:

```powershell
# Backend terminal
uv run --locked --no-env-file uvicorn app.main:app --host 127.0.0.1 --port 18086
# Frontend terminal
$env:BACKEND_URL = 'http://127.0.0.1:18086'
npm run dev -- --hostname 127.0.0.1 --port 3000
```

The backend command does not load the root `.env`. For optional real chat, deliberately supply `OPENROUTER_API_KEY` to the backend process. Board/authentication work without it. Docker serves the static export through FastAPI; it does not run the Next.js development server. Building requires network access for Google Fonts.

## Tests

From `frontend/`:

```sh
npm run test:unit
npm run lint
npm run typecheck
npm run build
npm run test:e2e:infra
npm run test:e2e
```

Ordinary browser tests own frontend port 3000 and backend port 8001, create a fresh temporary database, and mock chat. Stop your own development servers first; occupied ports cause failure. Filter through `npm run test:e2e -- -g "test name"`.

External tests reset the selected board and require `E2E_ALLOW_BOARD_RESET=1`. Use only a verified disposable instance, following [integrated verification](../docs/Part6_Integrated_Verification.md). See [frontend guidance](AGENTS.md) for isolation and Windows interruption limitations.
