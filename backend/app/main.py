import os

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

STATIC_DIR = os.environ.get("STATIC_DIR", "static")

app = FastAPI()


@app.get("/api/health")
def health():
    return {"status": "ok"}


app.mount("/", StaticFiles(directory=STATIC_DIR, html=True, check_dir=False), name="static")
