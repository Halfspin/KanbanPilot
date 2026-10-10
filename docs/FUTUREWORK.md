# Project Plan for Future Work

## Board edits while AI works

- **Board edits during an AI request are overwritten.** The AI works on the board as it was when the chat message was sent, and its returned board replaces the whole board. A card moved, added, edited or deleted while the AI is still thinking (about 15-20 seconds) is lost when the reply arrives. Possible fixes: disable board editing while a chat request is pending, or have the AI return operations (create, move, edit, delete) that the backend applies to the current board instead of a full board.
