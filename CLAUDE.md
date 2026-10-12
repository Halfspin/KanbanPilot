# CLAUDE.md

@AGENTS.md

Read root and applicable subdirectory `AGENTS.md` files before changes. [docs/PLAN.md](docs/PLAN.md) is the historical MVP design; [docs/PLAN_V2.md](docs/PLAN_V2.md) is the active remediation checklist. Record actual results there. Preserve unrelated changes and identify a failure's root cause before fixing it.

## Architecture

FastAPI serves the Next.js static export and JSON API in one Docker container. SQLite stores one complete `BoardData` per user. Sign in with `user` / `password`. Columns have fixed ids/order and renameable titles; cards support CRUD and mouse/keyboard movement.

The frontend serializes saves, tracks the latest acknowledged board, and locks every mutation during chat/logout checkpoints. Failed saves retain edits and offer retry. Protected 401 responses expire the session; other authentication errors stay visible. Obsolete responses cannot update a later board lifetime.

OpenRouter uses `openai/gpt-oss-120b` and Structured Outputs. The backend rejects missing/empty keys before client construction, validates returned boards and fixed columns before saving, and strips prohibited characters from assistant replies. Structural validation does not guarantee preservation of unrelated AI content. Concurrent tabs/direct clients can overwrite whole boards.

See [docs/DATABASE.md](docs/DATABASE.md), [frontend/AGENTS.md](frontend/AGENTS.md) and [backend/AGENTS.md](backend/AGENTS.md).

## Safe checks

From `backend/`:

```sh
uv sync --locked
uv run --locked --no-env-file pytest -k "not test_live_"
```

Do not load `.env` for ordinary checks. Clear inherited provider keys too. Optional real provider checks must be selected deliberately with `test_live_` names and temporary databases; see backend guidance.

From `frontend/`:

```sh
npm ci --strict-peer-deps --engine-strict
npm run test:unit
npm run lint
npm run typecheck
npm run build
npm run test:e2e:infra
npm run test:e2e
npm run test:e2e -- -g "test name"
```

Ordinary E2E owns backend 8001/frontend 3000 and fresh disposable data, with no service reuse. External E2E resets a board and requires exact `E2E_ALLOW_BOARD_RESET=1`; only use a verified disposable target. Follow [docs/Part6_Integrated_Verification.md](docs/Part6_Integrated_Verification.md). Do not aim tests at the normal app.

## Development and Docker

Follow [frontend/README.md](frontend/README.md) for two-terminal setup: development API port 8000, frontend 3000. The production scripts build/load image `pm-app`, replace its container, bind `127.0.0.1:8080` (or `PORT`) and retain volume `pm-data` on stop. Validate script arguments with stubs; use separate image/container/volume names for live tests.

During this session the user runs Docker lifecycle commands manually because of repeated Docker Desktop/WSL failures. Wait for confirmed readiness before targeted read-only inspection or tests. See [docs/Docker_Troubleshooting.md](docs/Docker_Troubleshooting.md); do not start WSL or Docker merely for diagnostics.
