# Project Plan

Each part lists its goal, a checklist of substeps, tests, and success criteria. The agent checks off substeps as they are completed. Parts marked **[sign-off]** stop for user approval before moving on.

## Key decisions

- **Container:** one Dockerfile, multi-stage. Stage 1 (Node) runs `next build` with `output: "export"` to produce `frontend/out`. Stage 2 (Python + uv) installs the backend and copies the static export in. FastAPI serves `/api/*` routes and the static site at `/`.
- **Backend:** FastAPI app in `backend/`, managed with `uv` (`pyproject.toml` + `uv.lock`). Tests with `pytest` and FastAPI's `TestClient`.
- **Database:** SQLite via Python's built-in `sqlite3`, file at `data/app.db`, mounted as a Docker volume so it survives container restarts. Created with schema on startup if missing.
- **Auth:** `POST /api/login` checks hardcoded `user` / `password` and sets an HTTP-only session cookie (signed with Starlette `SessionMiddleware`). `POST /api/logout` clears it. Board routes require the session. Users still exist as rows in the database so multiple users are possible later.
- **AI:** `openai` Python SDK pointed at `https://openrouter.ai/api/v1`, model `openai/gpt-oss-120b`, `OPENROUTER_API_KEY` from `.env` (passed to the container with `--env-file`). Structured Outputs via a JSON schema response format.
- **Scripts:** `scripts/start.sh` / `scripts/stop.sh` (Mac and Linux), `scripts/start.ps1` / `scripts/stop.ps1` (Windows). Start builds the image and runs the container on host port 8080; stop stops and removes it.
- **Frontend dev:** `npm run dev` still works for UI work; `next.config.ts` rewrites `/api/*` to `BACKEND_URL` (default `http://127.0.0.1:8000`) in dev only.
- **Saving:** the API exchanges the whole `BoardData` object (`GET`/`PUT /api/board`). This keeps the frontend model unchanged and gives the AI the same shape to read and return.

## Notes and risks

- **Static export limits:** `output: "export"` means no Next.js server features (API routes, middleware, server actions). All server logic lives in FastAPI, and auth checks happen client-side via `/api/me` plus server-side on every API route.
- **Fonts:** `next/font/google` downloads fonts at build time, so the Docker build needs network access.
- **AI-returned boards:** the model may return ids that do not match, drop cards, or produce invalid JSON. The backend validates every returned board with Pydantic (every `cardIds` entry exists in `cards`, every card belongs to exactly one column, column count unchanged) and saves nothing if validation fails.
- **Save conflicts:** the frontend saves the full board after each change. With one user and one tab this is fine; concurrent tabs would overwrite each other (acceptable for the MVP).
- **Secrets:** `.env` is already git-ignored. Never bake it into the image; pass it at runtime with `--env-file`.

---

## Part 1: Plan [sign-off]

- [x] Enrich this document with substeps, tests and success criteria for each part
- [x] Create `frontend/AGENTS.md` describing the existing frontend code
- [ ] User reviews and approves this plan

**Success criteria:** user approves the plan.

---

## Part 2: Scaffolding

Set up Docker, a FastAPI backend in `backend/`, and start/stop scripts. Serve a hello world page and an API call.

- [x] `backend/pyproject.toml` with `fastapi`, `uvicorn`; dev dependencies `pytest`, `httpx2` (Starlette test client); generate `uv.lock`
- [x] `backend/app/main.py`: `GET /api/health` returns `{"status": "ok"}`; static files served at `/` from a configurable directory (placeholder `index.html` that calls `/api/health` and shows the result)
- [x] `Dockerfile` at the project root (Python + uv stage only for now) and `.dockerignore`
- [x] `scripts/start.sh`, `scripts/stop.sh`, `scripts/start.ps1`, `scripts/stop.ps1` (optional `PORT` env var, default 8080)
- [x] `.gitignore`: add `data/` (SQLite file) and `frontend/test-results/`, `frontend/playwright-report/`; untrack the committed `frontend/test-results/.last-run.json`
- [x] Backend test for `/api/health`
- [x] Update `backend/AGENTS.md` and `scripts/AGENTS.md`; minimal root `README.md` with start/stop instructions

**Tests:** `uv run pytest` in `backend/` passes.

**Success criteria:** running the start script, then opening `http://localhost:8080` shows the hello world page displaying the health check result; `curl localhost:8080/api/health` returns ok; the stop script stops the container.

---

## Part 3: Add in Frontend

Build the frontend statically and serve it at `/`.

- [x] Set `output: "export"` in `next.config.ts` (plus dev-only `/api` rewrite)
- [x] Add the Node build stage to the Dockerfile and copy `frontend/out` into the Python image
- [x] Remove the placeholder `index.html`
- [x] Add card editing (title and details) to meet the business requirement; the demo currently only adds and removes cards
- [x] Unit tests for card editing; keep existing unit tests passing
- [x] Point Playwright at the running container (`baseURL` configurable via env var, default dev server) so e2e tests can run against the real build

**Tests:** `npm run test:unit`; `npm run test:e2e` against both dev server and the container; `npm run lint`; `npm run build` succeeds.

**Success criteria:** after the start script, `http://localhost:8080` shows the Kanban board with drag and drop, rename, add, edit and delete all working.
 - [x] Tests completed successfully.

---

## Part 4: Fake user sign in

Require login with `user` / `password` to see the board; allow logout.

- [x] Backend: `SessionMiddleware` with a secret (from env, with a default for local use); `POST /api/login`, `POST /api/logout`, `GET /api/me` (401 when not signed in)
- [x] Frontend: on load call `/api/me`; show a login form if 401, otherwise the board; logout button in the header
- [x] Login error message on wrong credentials

**Tests:**
- [ ]  Backend: login success sets cookie, wrong credentials return 401, `/api/me` before and after login, logout clears session
- [ ]  Frontend unit: login form renders, submits, shows error on failure
- [ ]  E2E: unauthenticated visit shows login; wrong password shows error; correct login shows board; logout returns to login

**Success criteria:** board is not visible without logging in; session survives page reload; logout works.
- [ ] Tests completed successfully.
---

## Part 5: Database modeling [sign-off]

Propose the schema, save it as JSON, document the approach.

- [ ] Write `docs/schema.json` describing tables and columns
- [ ] Write `docs/DATABASE.md` explaining the approach and how it maps to the frontend `BoardData` model
- [ ] User reviews and approves

**Proposed starting point** (to be finalized in this part):
- `users(id, username UNIQUE, password_hash, created_at)`
- `boards(id, user_id UNIQUE -> users, title)` - one board per user for the MVP
- `columns(id, board_id -> boards, title, position)`
- `cards(id, column_id -> columns, title, details, position)`

The API exchanges the full `BoardData` shape so the frontend model does not change.

**Success criteria:** user approves the schema.

---

## Part 6: Backend

API routes to read and change a user's board, backed by SQLite.

- [ ] `backend/app/db.py`: connect, create schema if missing, seed user `user` and a default board (five columns, sample cards) on first run
- [ ] `GET /api/board` returns `BoardData` for the signed-in user
- [ ] `PUT /api/board` replaces the board with a full `BoardData` payload (validated with Pydantic) in a single transaction
- [ ] Pydantic models mirroring `Card`, `Column`, `BoardData`
- [ ] Tests use a temporary database file

**Tests:** database created when missing; seed data present; get board; put board then get returns the same data; card moves, renames, adds and deletes persist; unauthenticated requests return 401; invalid payloads return 422.

**Success criteria:** all backend tests pass; data persists across container restarts (volume).

---

## Part 7: Frontend + Backend

The frontend uses the backend API so the board is persistent.

- [ ] `src/lib/api.ts` with `getBoard()` and `saveBoard()`
- [ ] `KanbanBoard` loads the board from the API after login (loading state while fetching) instead of `initialData`
- [ ] Every change (move, rename, add, edit, delete) saves the full board; column renames save on blur rather than per keystroke
- [ ] Remove `initialData` from the frontend once the backend seeds the board

**Tests:**
- Unit: API calls mocked; board renders from fetched data; each action triggers a save with the expected payload
- E2E against the container: make each kind of change, reload the page, confirm it persisted

**Success criteria:** all changes survive a page reload and a container restart.

---

## Part 8: AI connectivity

The backend can call OpenRouter.

- [ ] Add `openai` dependency; `backend/app/ai.py` with a client configured for OpenRouter and model `openai/gpt-oss-120b`
- [ ] Temporary `POST /api/ai/test` that asks "What is 2+2?" and returns the reply

**Tests:** unit test with the client mocked; a live connectivity test (marked so it only runs when `OPENROUTER_API_KEY` is set) asserting the reply contains "4".

**Success criteria:** live test passes from inside the container.

---

## Part 9: AI with the board

The AI receives the board JSON, the user's question and the conversation history, and responds with Structured Outputs.

- [ ] Response schema: `{ "reply": string, "board": BoardData | null }`
- [ ] `POST /api/chat` takes `{ message, history }`, loads the user's board, builds a system prompt with the board JSON and instructions, calls the model with the JSON schema response format
- [ ] If `board` is returned, validate it (see Notes and risks) and save it; return `{ reply, board }` to the client
- [ ] On model or validation failure, return a friendly error reply and leave the board unchanged
- [ ] Conversation history is held by the frontend and sent with each request (no chat persistence for the MVP)

**Tests:**
- Unit with the model mocked: reply only leaves the board unchanged; reply with board saves it; invalid board from the model is rejected without saving
- Live tests (key required): ask to create a card, move a card, and rename a card; verify the saved board

**Success criteria:** the AI can create, edit and move one or more cards through `/api/chat`.

---

## Part 10: AI chat sidebar

A sidebar chat in the UI; the board refreshes when the AI changes it.

- [ ] `ChatSidebar` component: message list, input, send button (purple), loading indicator, collapsible
- [ ] Sends message and history to `/api/chat`; appends the reply
- [ ] When the response includes a board, update the board state immediately
- [ ] Styling consistent with the color scheme

**Tests:**
- Unit: sending a message renders user and assistant messages; a response with a board updates the displayed board
- E2E with `/api/chat` mocked via Playwright route interception: chat updates the board without reload
- Manual check with the live model

**Success criteria:** user can chat with the AI in the sidebar, ask it to create, edit or move cards, and see the board update automatically.
