# Database

SQLite file at `DB_PATH` (default `data/app.db`; `/app/data` is the `pm-data` Docker volume), created with the schema below on startup if missing. Python's built-in `sqlite3`; every connection runs `PRAGMA foreign_keys = ON`. Machine-readable version: `schema.json`.

## Approach

Each user has one board, stored as a single JSON document in `boards.data`. The API reads and writes the whole `BoardData` object (`GET` / `PUT /api/board`), and the AI receives and returns the same shape, so the database stores exactly that shape:

- `GET /api/board`: one `SELECT data` for the signed-in user, returned as is.
- `PUT /api/board`: validate with Pydantic, then one `UPDATE boards SET data = ?, updated_at = CURRENT_TIMESTAMP`.

This avoids mapping code and id collisions: frontend ids (`col-backlog`, `card-1`, client- and AI-generated ids) only need to be unique within one board, and each board is its own document. The trade-off is that cards cannot be queried with SQL; the MVP never needs to.

## Schema

```sql
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS boards (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL CHECK (json_valid(data)),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

`boards.user_id UNIQUE` enforces one board per user. Dropping that constraint is all it takes to allow several boards per user later.

## Mapping to the frontend model

`boards.data` is the frontend `BoardData` (`frontend/src/lib/kanban.ts`) serialized with `json.dumps`:

```json
{
  "columns": [{ "id": "col-backlog", "title": "Backlog", "cardIds": ["card-1"] }],
  "cards": { "card-1": { "id": "card-1", "title": "...", "details": "..." } }
}
```

Column order is the order of `columns`; card order is the order of each `cardIds`. JSON keeps both, so a round trip loses nothing.

## Users and seeding

On first run the backend creates user `user` with a hash of `password` and a board holding the seed data (five columns, eight cards, as in the current frontend `initialData`). Login checks the `users` table. Passwords are hashed with stdlib `hashlib.scrypt` and a random salt, stored as `scrypt$<salt hex>$<hash hex>`.

## Where each rule is enforced

| Rule | Enforced by |
|---|---|
| Usernames are unique | Schema (`UNIQUE`) |
| One board per user | Schema (`UNIQUE user_id`) |
| Deleting a user deletes their board | Schema (`ON DELETE CASCADE`, needs `foreign_keys = ON`) |
| `data` is valid JSON | Schema (`CHECK json_valid`) |
| `data` matches the `BoardData` shape | Pydantic models |
| Every `cardIds` entry exists in `cards`, and each card's `id` matches its key | Pydantic validator |
| Every card is in exactly one column | Pydantic validator |
| Column count and column ids are fixed (columns can only be renamed) | Pydantic validator, comparing with the stored board |
| Full replace is atomic | Single `UPDATE` statement |
