import pytest

from app import db


def get_board(client):
    response = client.get("/api/board")
    assert response.status_code == 200
    return response.json()


def put_board(client, board):
    return client.put("/api/board", json=board)


def column(board, column_id):
    return next(c for c in board["columns"] if c["id"] == column_id)


def test_database_created_when_missing(db_path, client):
    assert db_path.exists()


def test_seed_board(signed_in):
    board = get_board(signed_in)
    assert [c["title"] for c in board["columns"]] == ["Backlog", "Discovery", "In Progress", "Review", "Done"]
    assert len(board["cards"]) == 8
    assert column(board, "col-backlog")["cardIds"] == ["card-1", "card-2"]
    assert board["cards"]["card-1"]["title"] == "Align roadmap themes"


def test_restart_keeps_existing_board(signed_in):
    board = get_board(signed_in)
    column(board, "col-done")["title"] = "Shipped"
    put_board(signed_in, board)
    db.init_db()
    assert column(get_board(signed_in), "col-done")["title"] == "Shipped"
    with db.connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM boards").fetchone()[0] == 1


@pytest.mark.parametrize("method", ["get", "put"])
def test_board_requires_login(client, method):
    response = client.request(method.upper(), "/api/board", json=db.SEED_BOARD.model_dump())
    assert response.status_code == 401


def test_put_then_get_returns_same_board(signed_in):
    board = get_board(signed_in)
    board["cards"]["card-1"]["details"] = "Changed"
    response = put_board(signed_in, board)
    assert response.status_code == 200
    assert response.json() == board
    assert get_board(signed_in) == board


def test_move_card_persists(signed_in):
    board = get_board(signed_in)
    column(board, "col-backlog")["cardIds"].remove("card-1")
    column(board, "col-review")["cardIds"].insert(0, "card-1")
    put_board(signed_in, board)
    saved = get_board(signed_in)
    assert column(saved, "col-backlog")["cardIds"] == ["card-2"]
    assert column(saved, "col-review")["cardIds"] == ["card-1", "card-6"]


def test_rename_column_persists(signed_in):
    board = get_board(signed_in)
    column(board, "col-backlog")["title"] = "Ideas"
    put_board(signed_in, board)
    assert column(get_board(signed_in), "col-backlog")["title"] == "Ideas"


def test_add_card_persists(signed_in):
    board = get_board(signed_in)
    board["cards"]["card-new"] = {"id": "card-new", "title": "New", "details": "Notes"}
    column(board, "col-discovery")["cardIds"].append("card-new")
    put_board(signed_in, board)
    saved = get_board(signed_in)
    assert saved["cards"]["card-new"]["title"] == "New"
    assert column(saved, "col-discovery")["cardIds"] == ["card-3", "card-new"]


def test_delete_card_persists(signed_in):
    board = get_board(signed_in)
    del board["cards"]["card-6"]
    column(board, "col-review")["cardIds"].remove("card-6")
    put_board(signed_in, board)
    saved = get_board(signed_in)
    assert "card-6" not in saved["cards"]
    assert column(saved, "col-review")["cardIds"] == []


def test_boards_are_per_user(signed_in):
    with db.connect() as conn:
        db.create_user(conn, "other", "secret")
    board = get_board(signed_in)
    column(board, "col-backlog")["title"] = "Mine"
    put_board(signed_in, board)

    signed_in.post("/api/logout")
    signed_in.post("/api/login", json={"username": "other", "password": "secret"})
    assert column(get_board(signed_in), "col-backlog")["title"] == "Backlog"


def break_missing_field(board):
    del board["cards"]["card-1"]["title"]


def break_unknown_card_id(board):
    column(board, "col-backlog")["cardIds"].append("card-missing")


def break_card_in_two_columns(board):
    column(board, "col-done")["cardIds"].append("card-1")


def break_orphan_card(board):
    column(board, "col-backlog")["cardIds"].remove("card-1")


def break_card_key_mismatch(board):
    board["cards"]["card-1"]["id"] = "card-other"


def break_card_column_collision(board):
    board["cards"]["col-backlog"] = {"id": "col-backlog", "title": "Collision", "details": ""}
    column(board, "col-discovery")["cardIds"].append("col-backlog")


def break_column_removed(board):
    board["columns"].pop()


def break_column_added(board):
    board["columns"].append({"id": "col-extra", "title": "Extra", "cardIds": []})


def break_columns_reordered(board):
    board["columns"].reverse()


@pytest.mark.parametrize(
    "break_board",
    [
        break_missing_field,
        break_unknown_card_id,
        break_card_in_two_columns,
        break_orphan_card,
        break_card_key_mismatch,
        break_card_column_collision,
        break_column_removed,
        break_column_added,
        break_columns_reordered,
    ],
)
def test_invalid_board_rejected(signed_in, break_board):
    board = get_board(signed_in)
    original = get_board(signed_in)
    break_board(board)
    assert put_board(signed_in, board).status_code == 422
    assert get_board(signed_in) == original
