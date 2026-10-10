# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

`AGENTS.md` (imported above) is the source of truth for requirements, technical decisions, color scheme and coding standards. `docs/PLAN.md` holds the 10-part build plan (all parts done) and `docs/FUTUREWORK.md` lists known limitations and ideas; read it and work through the parts in order, getting user sign-off where the plan requires it (Part 1 plan, Part 5 database schema). Subdirectory `AGENTS.md` files (`frontend/`, `backend/`, `scripts/`) describe each area and should be kept up to date as those areas are built.

## Current state

All ten parts are done: the multi-stage `Dockerfile` builds the Next.js static export and FastAPI serves it at `/` alongside `/api/health`; start/stop scripts run the container. Cards can be added, edited, deleted and dragged. Sign-in (`user` / `password`, checked against the SQLite `users` table) uses a backend session cookie. The backend stores each user's board as JSON in SQLite (`docs/DATABASE.md`); the frontend loads it with `GET /api/board` and saves the full board with `PUT /api/board` after every change. `backend/app/ai.py` calls OpenRouter (`openai/gpt-oss-120b`) with `OPENROUTER_API_KEY` from the project root `.env` (passed to the container with `--env-file`); `POST /api/chat` sends the board, history and message to the model with Structured Outputs and saves a returned board only after full validation. The frontend `ChatSidebar` (beside the board) sends messages plus history and shows a returned board immediately.

## Backend and container commands

```bash
cd backend && uv run pytest                      # all backend tests (live AI test skipped)
cd backend && uv run --env-file ../.env pytest   # also runs the live OpenRouter test
cd backend && uv run pytest tests/test_main.py::test_health
./scripts/start.sh   # or .\scripts\start.ps1 on Windows; builds and runs container pm-app
./scripts/stop.sh    # or .\scripts\stop.ps1
```

The scripts publish on host port 8080 by default (port 8000 is taken by another process on this dev machine); set `PORT` to use a different one.

## Frontend commands (run in `frontend/`)

```bash
npm install
npm run dev                         # Next.js dev server on :3000
npm run build
npm run lint
npm run test:unit                   # Vitest (jsdom), src/**/*.test.ts(x)
npx vitest run src/lib/kanban.test.ts   # single unit test file
npx vitest run -t "test name"           # single test by name
npm run test:e2e                    # Playwright (tests/), auto-starts backend on :8001 and dev server on :3000
E2E_BASE_URL=http://localhost:8080 npm run test:e2e   # e2e against the running container instead
npx playwright test -g "test name"      # single e2e test
npm run test:all
```

## Frontend architecture

- Next.js 16 App Router, React 19, Tailwind 4, `@dnd-kit` for drag and drop. `@/` maps to `frontend/src/`.
- `src/app/page.tsx` checks `/api/me` and renders `LoginForm` or `KanbanBoard`; `src/lib/api.ts` holds the fetch helpers. `KanbanBoard` is a client component that loads the board from the API and owns it in `useState`; each change calls `update()`, which sets state and queues a save.
- `src/lib/kanban.ts` defines the board data model, which the backend API, database schema and AI structured outputs should align with:
  - `BoardData = { columns: Column[]; cards: Record<string, Card> }`
  - `Column = { id, title, cardIds: string[] }` (column order and card order live in arrays; cards are a lookup map)
  - `moveCard()` is the pure function implementing drag-and-drop reordering within and across columns; `createId()` generates ids.
- Child components (`KanbanColumn`, `KanbanCard`, `NewCardForm`, `KanbanCardPreview` for the drag overlay) receive callbacks from `KanbanBoard`. `KanbanCard` holds local state for its inline edit form and drops the dnd-kit attributes/listeners while editing (spreading them, or using `disabled`, marks the inputs `aria-disabled`).
- `next.config.ts` returns `output: "export"` for builds and, for `next dev` only, rewrites `/api/*` to `BACKEND_URL` (default `http://127.0.0.1:8000`).

## Target architecture (per AGENTS.md / PLAN.md)

Single Docker container: FastAPI backend (managed with `uv`) serves the statically exported Next.js build at `/` plus JSON API routes; SQLite database created on first run; OpenRouter calls with model `openai/gpt-oss-120b` using Structured Outputs that return a chat reply plus an optional board update.
