# Backend

FastAPI app managed with uv (Python 3.13).

- `app/main.py` - FastAPI app. API routes live under `/api`; the static site is mounted at `/` from `STATIC_DIR` (default `static`). Routes must be registered before the static mount.
- `static/` - placeholder hello world page; replaced by the Next.js static export in Part 3.
- `tests/` - pytest tests using FastAPI's `TestClient` (needs `httpx2`).

## Commands (run in `backend/`)

```bash
uv sync
uv run uvicorn app.main:app --reload --port 8000
uv run pytest
uv run pytest tests/test_main.py::test_health
```

## Docker

The root `Dockerfile` installs locked dependencies with `uv sync --locked --no-dev`, copies `app/` and `static/` into `/app`, and runs uvicorn on port 8000.
