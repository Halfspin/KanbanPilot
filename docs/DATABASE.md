# Database

SQLite file at `DB_PATH` (default `data/app.db`; `/app/data` is the `pm-data` Docker volume), created with the schema below on startup if missing. Python's built-in `sqlite3`; every connection runs `PRAGMA foreign_keys = ON`. Machine-readable version: `schema.json`.

## Approach

Each user has one board, stored as a single JSON document in `boards.data`. The API reads and writes the whole `BoardData` object (`GET` / `PUT /api/board`). AI Structured Outputs use an `AIBoard` with a card list, which is converted to and validated as `BoardData` before persistence:

- `GET /api/board`: one `SELECT data` for the signed-in user, returned as is.
- `PUT /api/board`: validate with Pydantic, then one `UPDATE boards SET data = ?, updated_at = CURRENT_TIMESTAMP`.

Frontend ids (`col-backlog`, `card-1`, client- and AI-generated ids) are scoped to one board. Pydantic requires card and column ids to be disjoint. Cards cannot be queried individually with SQL; the MVP reads the complete board.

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

`boards.user_id UNIQUE` enforces one board per user. Multiple boards would also require a migration, board identifiers in database reads/writes and API routes, ownership checks for those identifiers, and UI board selection. Current queries select/update by user id alone; dropping the constraint is insufficient.

## Mapping to the frontend model

`boards.data` is the frontend `BoardData` (`frontend/src/lib/kanban.ts`) serialized with Pydantic's `model_dump_json()`. This abbreviated example illustrates its shape, rather than the complete five-column seed board:

```json
{
  "columns": [{ "id": "col-backlog", "title": "Backlog", "cardIds": ["card-1"] }],
  "cards": { "card-1": { "id": "card-1", "title": "...", "details": "..." } }
}
```

Column order is the order of `columns`; card order is the order of each `cardIds`. JSON keeps both, so a round trip loses nothing.

## Users and seeding

On first run the backend creates user `user` with a hash of `password` and a board holding the seed data (five columns, eight cards; `SEED_BOARD` in `backend/app/db.py`). Login checks the `users` table. Passwords are hashed with stdlib `hashlib.scrypt` and a random salt, stored as `scrypt$<salt hex>$<hash hex>`.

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
| Card ids are disjoint from column ids | Pydantic `BoardData.check_cards` validator, including AI conversion |
| Column ids and order remain fixed; titles can be renamed | Route-level `same_columns` compares the ordered ids with the stored board for PUT and chat |
| Full replace is atomic | Single `UPDATE` in a committed SQLite transaction |

Atomic replacement does not detect concurrent-client overwrites. The frontend checkpoint/lock protects its own tab; revision-based conflict detection is future work.
