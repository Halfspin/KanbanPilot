import re

PROHIBITED_CHARACTERS = re.compile(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF\uFE0F]")


def strip_assistant_reply(text: str) -> str:
    return PROHIBITED_CHARACTERS.sub("", text)
