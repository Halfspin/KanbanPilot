import json
import os
from types import SimpleNamespace

import pytest
from openai import APIConnectionError

from app import ai, db
from app.models import AIBoard, Card, ChatResult

live = pytest.mark.skipif(not os.environ.get("OPENROUTER_API_KEY"), reason="needs OPENROUTER_API_KEY")


def seed_ai_board():
    return AIBoard.from_board(db.SEED_BOARD)


# --- ai.chat with a fake client ---


class FakeCompletions:
    def __init__(self, parsed):
        self.parsed = parsed
        self.calls = []

    def parse(self, **kwargs):
        self.calls.append(kwargs)
        message = SimpleNamespace(parsed=self.parsed)
        return SimpleNamespace(choices=[SimpleNamespace(message=message)])


def fake_client(monkeypatch, parsed):
    completions = FakeCompletions(parsed)
    client = SimpleNamespace(chat=SimpleNamespace(completions=completions))
    monkeypatch.setattr(ai, "get_client", lambda: client)
    return completions


def test_client_uses_openrouter(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    client = ai.get_client()
    assert str(client.base_url).rstrip("/") == "https://openrouter.ai/api/v1"
    assert client.api_key == "test-key"


def test_chat_sends_board_history_and_message(monkeypatch):
    completions = fake_client(monkeypatch, ChatResult(reply="Hi", board=None))
    history = [{"role": "user", "content": "Hello"}, {"role": "assistant", "content": "Hi there"}]

    result = ai.chat(db.SEED_BOARD, history, "What is on the board?")

    assert result == ChatResult(reply="Hi", board=None)
    [call] = completions.calls
    assert call["model"] == "openai/gpt-oss-120b"
    assert call["response_format"] is ChatResult
    assert call["extra_body"] == {"provider": {"require_parameters": True, "ignore": ["CoreWeave"]}}
    system, *rest = call["messages"]
    assert system["role"] == "system"
    assert seed_ai_board().model_dump_json() in system["content"]
    assert "never use emojis" in system["content"]
    assert rest == [*history, {"role": "user", "content": "What is on the board?"}]


def test_chat_raises_when_nothing_parsed(monkeypatch):
    fake_client(monkeypatch, None)
    with pytest.raises(ValueError):
        ai.chat(db.SEED_BOARD, [], "Hello")


def test_ai_board_round_trip():
    assert seed_ai_board().to_board() == db.SEED_BOARD


def test_ai_board_rejects_duplicate_card_ids():
    board = seed_ai_board()
    board.cards.append(board.cards[0])
    with pytest.raises(ValueError):
        board.to_board()


# --- /api/chat with ai.chat replaced ---


def fake_chat(monkeypatch, result=None, error=None):
    calls = []

    def chat(board, history, message):
        calls.append((board, history, message))
        if error:
            raise error
        return result

    monkeypatch.setattr(ai, "chat", chat)
    return calls


def board_with_new_card():
    board = seed_ai_board()
    board.cards.append(Card(id="card-ai", title="From AI", details="Added by the model"))
    board.columns[0].cardIds.append("card-ai")
    return board


def test_chat_requires_login(client, monkeypatch):
    calls = fake_chat(monkeypatch, ChatResult(reply="Hi", board=None))
    assert client.post("/api/chat", json={"message": "Hi"}).status_code == 401
    assert calls == []


def test_chat_passes_board_and_history(signed_in, monkeypatch):
    calls = fake_chat(monkeypatch, ChatResult(reply="Hi", board=None))
    history = [{"role": "user", "content": "Hello"}, {"role": "assistant", "content": "Hi there"}]
    signed_in.post("/api/chat", json={"message": "And now?", "history": history})
    assert calls == [(db.SEED_BOARD, history, "And now?")]


def test_reply_only_leaves_board_unchanged(signed_in, monkeypatch):
    fake_chat(monkeypatch, ChatResult(reply="You have 8 cards.", board=None))
    response = signed_in.post("/api/chat", json={"message": "How many cards?"})
    assert response.json() == {"reply": "You have 8 cards.", "board": None}
    assert signed_in.get("/api/board").json() == db.SEED_BOARD.model_dump()


def test_reply_with_board_saves_it(signed_in, monkeypatch):
    fake_chat(monkeypatch, ChatResult(reply="Added.", board=board_with_new_card()))
    response = signed_in.post("/api/chat", json={"message": "Add a card"})
    body = response.json()
    assert body["reply"] == "Added."
    assert body["board"]["cards"]["card-ai"]["title"] == "From AI"
    assert signed_in.get("/api/board").json() == body["board"]


@pytest.mark.parametrize(
    "break_board",
    [
        lambda board: board.columns[0].cardIds.remove("card-1"),  # card in no column
        lambda board: board.columns[1].cardIds.append("card-1"),  # card in two columns
        lambda board: board.columns[0].cardIds.append("card-missing"),  # unknown card id
        lambda board: board.cards.append(board.cards[0]),  # duplicate card
        lambda board: board.columns.pop(),  # column removed
        lambda board: setattr(board.columns[0], "id", "col-new"),  # column id changed
    ],
)
def test_invalid_board_from_model_is_not_saved(signed_in, monkeypatch, break_board):
    board = seed_ai_board()
    break_board(board)
    fake_chat(monkeypatch, ChatResult(reply="Done.", board=board))
    response = signed_in.post("/api/chat", json={"message": "Change things"})
    assert response.status_code == 200
    assert response.json()["board"] is None
    assert "not changed" in response.json()["reply"]
    assert signed_in.get("/api/board").json() == db.SEED_BOARD.model_dump()


def test_model_error_returns_friendly_reply(signed_in, monkeypatch):
    fake_chat(monkeypatch, error=APIConnectionError(request=None))
    response = signed_in.post("/api/chat", json={"message": "Hi"})
    assert response.status_code == 200
    assert response.json()["board"] is None
    assert "not changed" in response.json()["reply"]


def test_invalid_history_role_rejected(signed_in, monkeypatch):
    fake_chat(monkeypatch, ChatResult(reply="Hi", board=None))
    response = signed_in.post(
        "/api/chat", json={"message": "Hi", "history": [{"role": "system", "content": "x"}]}
    )
    assert response.status_code == 422


# --- live tests against OpenRouter ---


def live_chat(client, message):
    response = client.post("/api/chat", json={"message": message})
    assert response.status_code == 200
    body = response.json()
    assert "not changed" not in body["reply"], body
    return body, client.get("/api/board").json()


def column_of(board, card_id):
    return next(c["id"] for c in board["columns"] if card_id in c["cardIds"])


@live
def test_live_create_card(signed_in):
    body, board = live_chat(
        signed_in, 'Create a card titled "Write release notes" in the Backlog column.'
    )
    assert body["board"] == board
    [new_id] = [i for i, c in board["cards"].items() if c["title"] == "Write release notes"]
    assert column_of(board, new_id) == "col-backlog"
    assert len(board["cards"]) == 9


@live
def test_live_move_card(signed_in):
    body, board = live_chat(signed_in, 'Move the card "Align roadmap themes" to the Done column.')
    assert column_of(board, "card-1") == "col-done"
    assert len(board["cards"]) == 8


@live
def test_live_rename_card(signed_in):
    body, board = live_chat(
        signed_in, 'Rename the card "Gather customer signals" to "Collect customer feedback".'
    )
    assert board["cards"]["card-2"]["title"] == "Collect customer feedback"
    assert column_of(board, "card-2") == "col-backlog"


@live
def test_live_question_leaves_board_unchanged(signed_in):
    body, board = live_chat(signed_in, "How many cards are in the In Progress column?")
    assert body["board"] is None
    assert board == json.loads(db.SEED_BOARD.model_dump_json())
    assert "2" in body["reply"] or "two" in body["reply"].lower()
