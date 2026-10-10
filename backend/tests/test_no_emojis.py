import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EMOJI = re.compile(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF\uFE0F]")
BINARY = {".ico", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".woff", ".woff2"}


def allowed(path: str) -> bool:
    # UI text lives in the frontend .tsx files; README.md may use emojis too (see AGENTS.md).
    return path == "README.md" or (path.startswith("frontend/src/") and path.endswith(".tsx"))


def test_no_emojis_outside_ui_and_readme():
    files = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
        cwd=ROOT, capture_output=True, text=True, check=True,
    ).stdout.splitlines()
    hits = []
    for path in files:
        if allowed(path) or Path(path).suffix in BINARY or not (ROOT / path).is_file():
            continue
        text = (ROOT / path).read_text(encoding="utf-8", errors="ignore")
        hits += [f"{path}:{n}" for n, line in enumerate(text.splitlines(), 1) if EMOJI.search(line)]
    assert hits == [], f"Emojis found (not allowed here, see AGENTS.md): {hits}"
