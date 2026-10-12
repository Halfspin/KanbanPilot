import os

from openai import OpenAI

from app.models import AIBoard, BoardData, ChatResult

BASE_URL = "https://openrouter.ai/api/v1"
MODEL = "openai/gpt-oss-120b"

SYSTEM_PROMPT = """You are the assistant in Kanban Pilot, a project management app with one Kanban board.
Help the user manage the board and answer questions about it. Keep replies short and plain, and never use emojis.

Respond with JSON matching the schema:
- "reply": your message to the user.
- "board": the complete updated board if the user asked you to create, edit, move or delete cards
  or rename columns; otherwise null.

Rules for "board":
- Write out the whole board: every column and every card that should remain, with its full id, title and details.
  Never abbreviate, never use "..." or placeholders. Never omit cards the user did not ask to delete.
- When deleting the final card, return an empty "cards" list and keep all columns with the same
  ids, order and titles and empty "cardIds" lists.
- Keep every column, with the same ids and in the same order. Change a column title only when asked.
- Every card appears exactly once in "cards" and exactly once in one column's "cardIds".
- Keep the ids of existing cards. Give each new card a new unique id such as "card-<random letters>".
- The order of "cardIds" is the order of cards in the column, top first.
- Leave anything the user did not ask about unchanged.

Current board:
{board}"""


def get_client() -> OpenAI:
    key = os.environ.get("OPENROUTER_API_KEY")
    if not key:
        raise ValueError("OPENROUTER_API_KEY is not set")
    return OpenAI(base_url=BASE_URL, api_key=key)


def chat(board: BoardData, history: list[dict], message: str) -> ChatResult:
    system = SYSTEM_PROMPT.format(board=AIBoard.from_board(board).model_dump_json())
    response = get_client().chat.completions.parse(
        model=MODEL,
        messages=[{"role": "system", "content": system}, *history, {"role": "user", "content": message}],
        response_format=ChatResult,
        # Only route to OpenRouter providers that support structured outputs. CoreWeave is
        # excluded: in testing its structured outputs for this model were mostly malformed boards.
        extra_body={"provider": {"require_parameters": True, "ignore": ["CoreWeave"]}},
    )
    result = response.choices[0].message.parsed
    if result is None:
        raise ValueError("The model returned no structured response")
    return result
