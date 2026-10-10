# Backend

FastAPI app managed with uv (Python 3.13).

- `app/main.py` - FastAPI app. The lifespan runs `db.init_db()`. API routes live under `/api`: `GET /api/health`, `POST /api/login` (checks the `users` table, 401 otherwise; stores `user_id` and `username` in the session), `POST /api/logout`, `GET /api/me`, `GET /api/board`, `PUT /api/board` (full `BoardData` replace; 422 if invalid or if column ids are added, removed or reordered), `POST /api/chat` (`{message, history}` -> `{reply, board}`; see below). The `current_user_id` dependency returns 401 when signed out. Sessions use Starlette `SessionMiddleware` (signed `session` cookie, needs `itsdangerous`) keyed by `SESSION_SECRET` (env var, with a local default); the static site is mounted at `/` from `STATIC_DIR` (default `static`, filled with the Next.js export in Docker). Routes must be registered before the static mount. The directory may be missing locally, so the API runs without a frontend build.
- `app/ai.py` - OpenRouter via the `openai` SDK (`BASE_URL`, `MODEL = "openai/gpt-oss-120b"`). `get_client()` reads `OPENROUTER_API_KEY` from the environment (no dotenv; Docker gets it from `--env-file .env`). `chat(board, history, message)` sends `SYSTEM_PROMPT` (instructions plus the board as JSON), the history and the message, and parses a `ChatResult` with Structured Outputs (`chat.completions.parse`). OpenRouter routing requires providers that support structured outputs and ignores CoreWeave, whose outputs for this model were mostly malformed boards in testing. Tests replace `get_client` (or `ai.chat`) with a fake.
- `/api/chat` flow: load the board, call `ai.chat`, convert `result.board` with `AIBoard.to_board()` (full `BoardData` validation) and check the column ids are unchanged; only then save. Any model or validation error is logged and returns a friendly `reply` with `board: null`, leaving the board unchanged. History is held by the frontend (roles `user` / `assistant` only).
- `app/models.py` - Pydantic `Card`, `Column`, `BoardData` mirroring the frontend types; a validator requires every card to be in exactly one column and card keys to match ids. `AIBoard` is `BoardData` with `cards` as a list (strict structured outputs cannot express a map); `from_board` / `to_board` convert via `model_dump` so no model instances are shared (sharing once let tests mutate `SEED_BOARD`). `ChatResult = {reply, board: AIBoard | null}`.
- `app/db.py` - SQLite access (see `docs/DATABASE.md`). `DB_PATH` (env var, default `data/app.db`); `connect()` context manager (foreign keys on, commits, closes); `init_db()` creates the schema and seeds user `user` / `password` with `SEED_BOARD` if missing; scrypt password hashing; `authenticate`, `get_board`, `save_board`, `create_user`.
- `tests/` - pytest tests using FastAPI's `TestClient` (needs `httpx2`). `conftest.py` points `STATIC_DIR` at a temporary stub `index.html` and provides fixtures `db_path` (temporary database per test), `client` (runs the lifespan) and `signed_in`.

## Commands (run in `backend/`)

```bash
uv sync
uv run uvicorn app.main:app --reload --port 8000
uv run pytest                        # live OpenRouter test skipped
uv run --env-file ../.env pytest     # includes the live tests (real model calls, uses the API key)
uv run pytest tests/test_main.py::test_health
```

## Docker

The root `Dockerfile` builds the frontend in a Node stage, then installs locked dependencies with `uv sync --locked --no-dev`, copies `app/` and the frontend's `out/` (as `static/`) into `/app`, and runs uvicorn on port 8000. The database lives in `/app/data`, mounted as the `pm-data` volume by the start scripts.
