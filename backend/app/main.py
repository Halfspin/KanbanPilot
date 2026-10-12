import logging
import os
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from openai import OpenAIError
from pydantic import BaseModel, ValidationError
from starlette.middleware.sessions import SessionMiddleware

from app import ai, db
from app.models import BoardData
from app.text_policy import strip_assistant_reply

logger = logging.getLogger(__name__)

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


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    message: str
    history: list[ChatMessage] = []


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


def same_columns(a: BoardData, b: BoardData) -> bool:
    return [column.id for column in a.columns] == [column.id for column in b.columns]


@app.put("/api/board")
def put_board(board: BoardData, user_id: int = Depends(current_user_id)) -> BoardData:
    if not same_columns(board, db.get_board(user_id)):
        raise HTTPException(status_code=422, detail="Columns can be renamed but not added, removed or reordered")
    db.save_board(user_id, board)
    return board


@app.post("/api/chat")
def chat(request: ChatRequest, user_id: int = Depends(current_user_id)):
    current = db.get_board(user_id)
    history = [message.model_dump() for message in request.history]
    try:
        result = ai.chat(current, history, request.message)
        board = result.board.to_board() if result.board else None
        if board and not same_columns(board, current):
            raise ValueError("The model changed the columns")
    except (OpenAIError, ValidationError, ValueError):
        logger.exception("Chat failed")
        return {"reply": "Sorry, something went wrong and the board was not changed. Please try again.", "board": None}
    if board:
        db.save_board(user_id, board)
    return {"reply": strip_assistant_reply(result.reply), "board": board}


app.mount("/", StaticFiles(directory=STATIC_DIR, html=True, check_dir=False), name="static")
