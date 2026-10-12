import json
import os
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from openai import APIConnectionError

from app import ai, db
from app.models import AIBoard, BoardData, Card, ChatResult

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
    monkeypatch.setenv("OPENAI_API_KEY", "unused-fallback-key")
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
    assert signed_in.get("/api/board").json() == db.SEED_BOARD.model_dump()


def test_invalid_history_role_rejected(signed_in, monkeypatch):
    fake_chat(monkeypatch, ChatResult(reply="Hi", board=None))
    response = signed_in.post(
        "/api/chat", json={"message": "Hi", "history": [{"role": "system", "content": "x"}]}
    )
    assert response.status_code == 422


def test_card_column_collision_from_model_is_not_saved(signed_in, monkeypatch):
    original = signed_in.get("/api/board").json()
    board = seed_ai_board()
    board.cards.append(Card(id="col-backlog", title="Collision", details=""))
    board.columns[1].cardIds.append("col-backlog")
    fake_chat(monkeypatch, ChatResult(reply="Done.", board=board))

    response = signed_in.post("/api/chat", json={"message": "Add a card"})

    assert response.status_code == 200
    assert response.json()["board"] is None
    assert "not changed" in response.json()["reply"]
    assert signed_in.get("/api/board").json() == original


@pytest.mark.parametrize("with_board", [False, True])
def test_reply_policy_preserves_ordinary_text(signed_in, monkeypatch, with_board):
    prohibited = "\U0001F000\U0001FAFF\u2600\u27BF\u2B00\u2BFF\uFE0F"
    expected = "Caf\u00e9: ready.\nNext step?"
    board = board_with_new_card() if with_board else None
    fake_chat(monkeypatch, ChatResult(reply=f"{prohibited}Caf\u00e9: ready.\nNext{prohibited} step?", board=board))

    response = signed_in.post("/api/chat", json={"message": "Update the board"})

    assert response.status_code == 200
    assert response.json()["reply"] == expected
    expected_board = board.to_board().model_dump() if board else db.SEED_BOARD.model_dump()
    assert response.json()["board"] == (expected_board if board else None)
    assert signed_in.get("/api/board").json() == expected_board


def test_reply_policy_allows_an_empty_stripped_reply(signed_in, monkeypatch):
    fake_chat(monkeypatch, ChatResult(reply="\U0001F600\uFE0F", board=None))
    response = signed_in.post("/api/chat", json={"message": "Hi"})
    assert response.status_code == 200
    assert response.json() == {"reply": "", "board": None}
    assert signed_in.get("/api/board").json() == db.SEED_BOARD.model_dump()


def test_reply_policy_preserves_user_and_card_content(signed_in, monkeypatch):
    board = signed_in.get("/api/board").json()
    board["cards"]["card-1"]["title"] = "Title \U0001F600"
    board["cards"]["card-1"]["details"] = "Details \u2600\uFE0F"
    board["columns"][0]["title"] = "Ideas \u2B50"
    assert signed_in.put("/api/board", json=board).status_code == 200
    ai_board = AIBoard.from_board(BoardData.model_validate(board))
    completions = fake_client(monkeypatch, ChatResult(reply="Saved.\U0001F600", board=ai_board))
    message = "Keep this \U0001F600"
    history = [{"role": "user", "content": "History \u2600"}, {"role": "assistant", "content": "Earlier \u2B50"}]

    response = signed_in.post("/api/chat", json={"message": message, "history": history})

    assert response.status_code == 200
    assert response.json() == {"reply": "Saved.", "board": board}
    assert signed_in.get("/api/board").json() == board
    [call] = completions.calls
    system, *rest = call["messages"]
    assert ai_board.model_dump_json() in system["content"]
    assert rest == [*history, {"role": "user", "content": message}]


def one_card_board():
    board = seed_ai_board()
    board.cards = [board.cards[0]]
    for column in board.columns:
        column.cardIds = ["card-1"] if column.id == "col-backlog" else []
    return board.to_board().model_dump()


def test_final_card_prompt_and_deletion_persist(signed_in, monkeypatch):
    original = one_card_board()
    assert signed_in.put("/api/board", json=original).status_code == 200
    empty = AIBoard.from_board(BoardData.model_validate(original))
    empty.cards = []
    for column in empty.columns:
        column.cardIds = []
    completions = fake_client(monkeypatch, ChatResult(reply="Deleted the final card.", board=empty))

    response = signed_in.post("/api/chat", json={"message": "Delete the final card."})

    assert response.status_code == 200
    expected = empty.to_board().model_dump()
    assert response.json() == {"reply": "Deleted the final card.", "board": expected}
    assert signed_in.get("/api/board").json() == expected
    assert [(c["id"], c["title"]) for c in expected["columns"]] == [(c["id"], c["title"]) for c in original["columns"]]
    [call] = completions.calls
    prompt = call["messages"][0]["content"]
    assert 'never return an empty "cards" list' not in prompt
    assert "Never omit cards the user did not ask to delete" in prompt
    assert 'return an empty "cards" list' in prompt
    assert 'empty "cardIds" lists' in prompt


def test_ordinary_deletion_preserves_unrelated_cards(signed_in, monkeypatch):
    original = signed_in.get("/api/board").json()
    board = seed_ai_board()
    board.cards = [card for card in board.cards if card.id != "card-1"]
    board.columns[0].cardIds.remove("card-1")
    fake_chat(monkeypatch, ChatResult(reply="Deleted the requested card.", board=board))

    response = signed_in.post("/api/chat", json={"message": "Delete card-1."})

    expected = board.to_board().model_dump()
    assert response.status_code == 200
    assert response.json()["board"] == expected
    assert signed_in.get("/api/board").json() == expected
    assert expected["cards"] == {key: card for key, card in original["cards"].items() if key != "card-1"}
    assert expected["columns"][1:] == original["columns"][1:]
    assert expected["columns"][0]["cardIds"] == ["card-2"]


@pytest.fixture(params=[None, ""], ids=["missing", "empty"])
def unconfigured_openrouter(monkeypatch, request):
    if request.param is None:
        monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    else:
        monkeypatch.setenv("OPENROUTER_API_KEY", request.param)
    monkeypatch.setenv("OPENAI_API_KEY", "unused-fallback-key")
    constructor = Mock(side_effect=AssertionError("SDK construction must not occur without an OpenRouter key"))
    monkeypatch.setattr(ai, "OpenAI", constructor)
    return constructor


def test_unconfigured_client_fails_before_sdk_construction(unconfigured_openrouter):
    with pytest.raises(ValueError, match="^OPENROUTER_API_KEY is not set$"):
        ai.get_client()
    unconfigured_openrouter.assert_not_called()


def test_unconfigured_chat_is_friendly_and_preserves_board(signed_in, unconfigured_openrouter, caplog):
    original = signed_in.get("/api/board").json()
    response = signed_in.post("/api/chat", json={"message": "Add a card."})
    assert response.status_code == 200
    assert response.json()["board"] is None
    assert "not changed" in response.json()["reply"]
    assert signed_in.get("/api/board").json() == original
    assert "OPENROUTER_API_KEY is not set" in caplog.text
    assert "unused-fallback-key" not in caplog.text
    unconfigured_openrouter.assert_not_called()


def test_unconfigured_board_and_auth_still_work(unconfigured_openrouter, request):
    # Start the application's lifespan only after removing AI configuration.
    client = request.getfixturevalue("client")
    assert client.get("/api/health").json() == {"status": "ok"}
    assert client.get("/api/board").status_code == 401
    assert client.post("/api/login", json={"username": "user", "password": "password"}).status_code == 200
    assert client.get("/api/me").json() == {"username": "user"}
    board = client.get("/api/board").json()
    board["cards"]["card-1"]["details"] = "Saved without AI configuration"
    assert client.put("/api/board", json=board).json() == board
    assert client.get("/api/board").json() == board
    assert client.post("/api/logout").status_code == 200
    assert client.get("/api/me").status_code == 401
    unconfigured_openrouter.assert_not_called()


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


@live
def test_live_delete_final_card(signed_in):
    original = one_card_board()
    assert signed_in.put("/api/board", json=original).status_code == 200
    body, board = live_chat(signed_in, 'Delete the only card, "Align roadmap themes". Keep all columns unchanged.')
    assert body["board"] == board
    assert board["cards"] == {}
    assert all(column["cardIds"] == [] for column in board["columns"])
    assert [(c["id"], c["title"]) for c in board["columns"]] == [(c["id"], c["title"]) for c in original["columns"]]
