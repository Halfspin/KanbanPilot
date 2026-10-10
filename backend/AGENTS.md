# Backend

FastAPI app managed with uv (Python 3.13).

- `app/main.py` - FastAPI app. API routes live under `/api`: `GET /api/health`, `POST /api/login` (hardcoded `user` / `password`, 401 otherwise), `POST /api/logout`, `GET /api/me` (401 when signed out). Sessions use Starlette `SessionMiddleware` (signed `session` cookie, needs `itsdangerous`) keyed by `SESSION_SECRET` (env var, with a local default); the static site is mounted at `/` from `STATIC_DIR` (default `static`, filled with the Next.js export in Docker). Routes must be registered before the static mount. The directory may be missing locally, so the API runs without a frontend build.
- `tests/` - pytest tests using FastAPI's `TestClient` (needs `httpx2`). `conftest.py` points `STATIC_DIR` at a temporary stub `index.html`.

## Commands (run in `backend/`)

```bash
uv sync
uv run uvicorn app.main:app --reload --port 8000
uv run pytest
uv run pytest tests/test_main.py::test_health
```

## Docker

The root `Dockerfile` builds the frontend in a Node stage, then installs locked dependencies with `uv sync --locked --no-dev`, copies `app/` and the frontend's `out/` (as `static/`) into `/app`, and runs uvicorn on port 8000.
