import os
import tempfile
from pathlib import Path

# Serve a stub page so tests don't depend on the frontend build.
static_dir = Path(tempfile.mkdtemp())
(static_dir / "index.html").write_text("<h1>Kanban Studio</h1>")
os.environ["STATIC_DIR"] = str(static_dir)
