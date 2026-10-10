import os

from openai import OpenAI

BASE_URL = "https://openrouter.ai/api/v1"
MODEL = "openai/gpt-oss-120b"


def get_client() -> OpenAI:
    return OpenAI(base_url=BASE_URL, api_key=os.environ["OPENROUTER_API_KEY"])


def ask(prompt: str) -> str:
    response = get_client().chat.completions.create(
        model=MODEL,
        messages=[{"role": "user", "content": prompt}],
    )
    return response.choices[0].message.content
