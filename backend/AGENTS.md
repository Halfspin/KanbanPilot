# Backend

FastAPI app managed with uv (Python 3.13).

- `app/main.py` - FastAPI app. The lifespan runs `db.init_db()`. API routes live under `/api`: `GET /api/health`, `POST /api/login` (checks the `users` table, 401 otherwise; stores `user_id` and `username` in the session), `POST /api/logout`, `GET /api/me`, `GET /api/board`, `PUT /api/board` (full `BoardData` replace; 422 if invalid or if column ids are added, removed or reordered), `POST /api/chat` (`{message, history}` -> `{reply, board}`; see below). The `current_user_id` dependency returns 401 when signed out. Sessions use Starlette `SessionMiddleware` (signed `session` cookie, needs `itsdangerous`) keyed by `SESSION_SECRET` (env var, with a local default); the static site is mounted at `/` from `STATIC_DIR` (default `static`, filled with the Next.js export in Docker). Routes must be registered before the static mount. The directory may be missing locally, so the API runs without a frontend build.
- `app/ai.py` - OpenRouter via the `openai` SDK (`BASE_URL`, `MODEL = "openai/gpt-oss-120b"`). `get_client()` rejects missing/empty `OPENROUTER_API_KEY` before constructing the client, even when `OPENAI_API_KEY` is present. No dotenv loading; Docker gets configuration from `--env-file .env`. `chat(board, history, message)` sends `SYSTEM_PROMPT` (instructions plus the board as JSON), history and message, and parses a `ChatResult` with Structured Outputs (`chat.completions.parse`). Routing requires structured-output support and excludes CoreWeave. The prompt permits deletion of the final card while retaining fixed columns. Tests replace `get_client` or `ai.chat` with a fake.
- `/api/chat` flow: load the board, call `ai.chat`, convert with `AIBoard.to_board()` (full `BoardData` validation), check ordered column ids with `same_columns`, then save before responding. Caught `OpenAIError`, `ValidationError` and `ValueError` return a friendly reply with `board: null`, leaving stored data unchanged. The shared `text_policy.py` character pattern sanitizes assistant replies; user history and card content are preserved. History is held by the frontend (roles `user` / `assistant` only).
- `app/models.py` - Pydantic `Card`, `Column`, `BoardData` mirror the frontend types. Every card must appear exactly once, map keys must match ids, and card ids must be disjoint from column ids. Fixed column ids/order are checked against the stored board at the route layer. `AIBoard` uses a card list for strict Structured Outputs; conversion copies models and validates `BoardData`. `ChatResult = {reply, board: AIBoard | null}`.
- `app/db.py` - SQLite access (see `docs/DATABASE.md`). `DB_PATH` (env var, default `data/app.db`); `connect()` context manager (foreign keys on, commits, closes); `init_db()` creates the schema and seeds user `user` / `password` with `SEED_BOARD` if missing; scrypt password hashing; `authenticate`, `get_board`, `save_board`, `create_user`.
- `tests/` - pytest tests using FastAPI's `TestClient` (needs `httpx2`). `conftest.py` points `STATIC_DIR` at a temporary stub `index.html` and provides fixtures `db_path` (temporary database per test), `client` (runs the lifespan) and `signed_in`.

## Commands (run in `backend/`)

```bash
uv sync --locked
uv run --locked --no-env-file uvicorn app.main:app --host 127.0.0.1 --port 8000
uv run --locked --no-env-file pytest -k "not test_live_"
uv run --locked --no-env-file pytest tests/test_main.py::test_health
```

Clear inherited `OPENROUTER_API_KEY` and `OPENAI_API_KEY` for ordinary checks. Tests use temporary databases. Live tests are optional real provider calls; only when deliberately selected, run `uv run --locked --env-file ../.env pytest -k "test_live_"`. Retain that prefix for every live test. A plain unfiltered pytest command may run them if a key is inherited.

## Docker

The root `Dockerfile` builds the frontend in a Node stage, then installs locked dependencies with `uv sync --locked --no-dev`, copies `app/` and the frontend's `out/` (as `static/`) into `/app`, and runs uvicorn on port 8000. The database lives in `/app/data`, mounted as the `pm-data` volume by the start scripts.
