# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

`AGENTS.md` (imported above) is the source of truth for requirements, technical decisions, color scheme and coding standards. `docs/PLAN.md` holds the 10-part build plan; read it and work through the parts in order, getting user sign-off where the plan requires it (Part 1 plan, Part 5 database schema). Subdirectory `AGENTS.md` files (`frontend/`, `backend/`, `scripts/`) describe each area and should be kept up to date as those areas are built.

## Current state

Part 2 (scaffolding) is done: a FastAPI backend serving `/api/health` and a placeholder page, the root `Dockerfile`, and start/stop scripts. The frontend is not yet wired into the container. The project root `.env` holds `OPENROUTER_API_KEY`.

## Backend and container commands

```bash
cd backend && uv run pytest                      # all backend tests
cd backend && uv run pytest tests/test_main.py::test_health
./scripts/start.sh   # or .\scripts\start.ps1 on Windows; builds and runs container pm-app
./scripts/stop.sh    # or .\scripts\stop.ps1
```

Set `PORT` to publish on a host port other than 8000 (on this dev machine port 8000 is taken by another process; use 8080).

## Frontend commands (run in `frontend/`)

```bash
npm install
npm run dev                         # Next.js dev server on :3000
npm run build
npm run lint
npm run test:unit                   # Vitest (jsdom), src/**/*.test.ts(x)
npx vitest run src/lib/kanban.test.ts   # single unit test file
npx vitest run -t "test name"           # single test by name
npm run test:e2e                    # Playwright (tests/), auto-starts dev server on 127.0.0.1:3000
npx playwright test -g "test name"      # single e2e test
npm run test:all
```

## Frontend architecture

- Next.js 16 App Router, React 19, Tailwind 4, `@dnd-kit` for drag and drop. `@/` maps to `frontend/src/`.
- `src/app/page.tsx` renders only `KanbanBoard`, a client component that owns all board state in `useState`, initialized from `initialData`. There is no persistence or API call yet; Part 7 of the plan replaces this with backend calls.
- `src/lib/kanban.ts` defines the board data model, which the backend API, database schema and AI structured outputs should align with:
  - `BoardData = { columns: Column[]; cards: Record<string, Card> }`
  - `Column = { id, title, cardIds: string[] }` (column order and card order live in arrays; cards are a lookup map)
  - `moveCard()` is the pure function implementing drag-and-drop reordering within and across columns; `createId()` generates ids.
- Child components (`KanbanColumn`, `KanbanCard`, `NewCardForm`, `KanbanCardPreview` for the drag overlay) are presentational and receive callbacks from `KanbanBoard`.

## Target architecture (per AGENTS.md / PLAN.md)

Single Docker container: FastAPI backend (managed with `uv`) serves the statically exported Next.js build at `/` plus JSON API routes; SQLite database created on first run; OpenRouter calls with model `openai/gpt-oss-120b` using Structured Outputs that return a chat reply plus an optional board update. Start/stop scripts for Mac, Windows and Linux go in `scripts/`. Static serving requires configuring Next.js static export in `next.config.ts`.
