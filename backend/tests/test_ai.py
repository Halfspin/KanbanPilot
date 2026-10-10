import os
from types import SimpleNamespace

import pytest

from app import ai


class FakeCompletions:
    def __init__(self, reply):
        self.reply = reply
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        message = SimpleNamespace(content=self.reply)
        return SimpleNamespace(choices=[SimpleNamespace(message=message)])


@pytest.fixture
def fake_completions(monkeypatch):
    completions = FakeCompletions("2 + 2 = 4")
    client = SimpleNamespace(chat=SimpleNamespace(completions=completions))
    monkeypatch.setattr(ai, "get_client", lambda: client)
    return completions


def test_client_uses_openrouter(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    client = ai.get_client()
    assert str(client.base_url).rstrip("/") == "https://openrouter.ai/api/v1"
    assert client.api_key == "test-key"


def test_ask_sends_prompt_to_model(fake_completions):
    assert ai.ask("What is 2+2?") == "2 + 2 = 4"
    assert fake_completions.calls == [
        {"model": "openai/gpt-oss-120b", "messages": [{"role": "user", "content": "What is 2+2?"}]}
    ]


def test_ai_test_endpoint(signed_in, fake_completions):
    response = signed_in.post("/api/ai/test")
    assert response.status_code == 200
    assert response.json() == {"reply": "2 + 2 = 4"}


def test_ai_test_requires_login(client, fake_completions):
    assert client.post("/api/ai/test").status_code == 401
    assert fake_completions.calls == []


@pytest.mark.skipif(not os.environ.get("OPENROUTER_API_KEY"), reason="needs OPENROUTER_API_KEY")
def test_live_two_plus_two():
    assert "4" in ai.ask("What is 2+2?")
