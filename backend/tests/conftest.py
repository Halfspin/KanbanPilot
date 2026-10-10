import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Serve a stub page so tests don't depend on the frontend build.
static_dir = Path(tempfile.mkdtemp())
(static_dir / "index.html").write_text("<h1>Kanban Pilot</h1>")
os.environ["STATIC_DIR"] = str(static_dir)

from app import db  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture
def db_path(tmp_path, monkeypatch):
    path = tmp_path / "data" / "app.db"
    monkeypatch.setattr(db, "DB_PATH", str(path))
    return path


@pytest.fixture
def client(db_path):
    # The context manager runs the lifespan, which creates the database.
    with TestClient(app) as client:
        yield client


@pytest.fixture
def signed_in(client):
    client.post("/api/login", json={"username": "user", "password": "password"})
    return client
