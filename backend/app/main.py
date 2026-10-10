import os
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from starlette.middleware.sessions import SessionMiddleware

from app import ai, db
from app.models import BoardData

STATIC_DIR = os.environ.get("STATIC_DIR", "static")
SESSION_SECRET = os.environ.get("SESSION_SECRET", "dev-secret-change-me")


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    yield


app = FastAPI(lifespan=lifespan)
app.add_middleware(SessionMiddleware, secret_key=SESSION_SECRET)


class Credentials(BaseModel):
    username: str
    password: str


def current_user_id(request: Request) -> int:
    user_id = request.session.get("user_id")
    if user_id is None:
        raise HTTPException(status_code=401, detail="Not signed in")
    return user_id


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/login")
def login(credentials: Credentials, request: Request):
    user_id = db.authenticate(credentials.username, credentials.password)
    if user_id is None:
        raise HTTPException(status_code=401, detail="Invalid username or password")
    request.session["user_id"] = user_id
    request.session["username"] = credentials.username
    return {"username": credentials.username}


@app.post("/api/logout")
def logout(request: Request):
    request.session.clear()
    return {"status": "ok"}


@app.get("/api/me")
def me(request: Request, user_id: int = Depends(current_user_id)):
    return {"username": request.session["username"]}


@app.get("/api/board")
def get_board(user_id: int = Depends(current_user_id)) -> BoardData:
    return db.get_board(user_id)


@app.put("/api/board")
def put_board(board: BoardData, user_id: int = Depends(current_user_id)) -> BoardData:
    current = db.get_board(user_id)
    if [column.id for column in board.columns] != [column.id for column in current.columns]:
        raise HTTPException(status_code=422, detail="Columns can be renamed but not added, removed or reordered")
    db.save_board(user_id, board)
    return board


@app.post("/api/ai/test")
def ai_test(user_id: int = Depends(current_user_id)):
    # Temporary connectivity check, replaced by /api/chat in Part 9.
    return {"reply": ai.ask("What is 2+2?")}


app.mount("/",StaticFiles(directory=STATIC_DIR, html=True, check_dir=False), name="static")
