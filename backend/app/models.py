from pydantic import BaseModel, model_validator


class Card(BaseModel):
    id: str
    title: str
    details: str


class Column(BaseModel):
    id: str
    title: str
    cardIds: list[str]


class BoardData(BaseModel):
    columns: list[Column]
    cards: dict[str, Card]

    @model_validator(mode="after")
    def check_cards(self):
        placed = [card_id for column in self.columns for card_id in column.cardIds]
        if len(placed) != len(set(placed)):
            raise ValueError("A card is listed more than once")
        if set(placed) != set(self.cards):
            raise ValueError("Every card must be in exactly one column")
        if any(key != card.id for key, card in self.cards.items()):
            raise ValueError("Card keys must match card ids")
        if set(self.cards) & {column.id for column in self.columns}:
            raise ValueError("Card ids must not match column ids")
        return self


class AIBoard(BaseModel):
    """BoardData with cards as a list: strict structured outputs do not allow maps."""

    columns: list[Column]
    cards: list[Card]

    @classmethod
    def from_board(cls, board: BoardData) -> "AIBoard":
        data = board.model_dump()
        return cls(columns=data["columns"], cards=list(data["cards"].values()))

    def to_board(self) -> BoardData:
        if len({card.id for card in self.cards}) != len(self.cards):
            raise ValueError("Card ids must be unique")
        data = self.model_dump()
        return BoardData(columns=data["columns"], cards={card["id"]: card for card in data["cards"]})


class ChatResult(BaseModel):
    reply: str
    board: AIBoard | None
