# Frontend

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, `@dnd-kit` for drag and drop. Built as a static export (`output: "export"`) that FastAPI serves in Docker. Sign-in goes through the backend session; the board is loaded from and saved to the backend (`GET`/`PUT /api/board`).

`next.config.ts` exports a function of the build phase: builds get `output: "export"` (to `out/`); `next dev` instead rewrites `/api/*` to `BACKEND_URL` (default `http://127.0.0.1:8000`). No Next.js server features (API routes, middleware, server actions, `next start`).

## Layout

- `src/app/layout.tsx` - root layout, loads Space Grotesk (`--font-display`) and Manrope (`--font-body`) via `next/font/google`.
- `src/app/page.tsx` - client component: calls `/api/me` on load, renders nothing while checking, `LoginForm` when signed out, otherwise `KanbanBoard` with a logout handler.
- `src/lib/api.ts` - fetch helpers for the backend (`getMe`, `login`, `logout`, `getBoard`, `saveBoard`, `sendChat`). `getBoard`/`saveBoard`/`sendChat` throw `ApiError` (with `status`) on failure.
- `src/app/globals.css` - color scheme as CSS variables (`--accent-yellow`, `--primary-blue`, `--secondary-purple`, `--navy-dark`, `--gray-text`, plus `--surface`, `--stroke`, `--shadow`). Components reference these with Tailwind arbitrary values, e.g. `bg-[var(--primary-blue)]`. Note: Tailwind scans every file in `frontend/` (including this one) for class names, so never write invalid class-like placeholders here.
- `src/lib/kanban.ts` - data model and pure board logic.
- `src/test/seedBoard.ts` - the seed board (same as the backend's `SEED_BOARD`), used by unit and e2e tests.
- `src/components/` - UI components.

## Data model (`src/lib/kanban.ts`)

```ts
type Card = { id: string; title: string; details: string };
type Column = { id: string; title: string; cardIds: string[] };
type BoardData = { columns: Column[]; cards: Record<string, Card> };
```

Column order is the order of `columns`; card order within a column is `cardIds`. `moveCard(columns, activeId, overId)` is a pure function handling reorder within a column, move across columns, and drop onto an empty column area. `createId(prefix)` generates ids.

## Components

- `LoginForm` - username/password form; calls `login()` and shows "Invalid username or password" on failure.
- `KanbanBoard` - takes `onLogout` (header "Log out" button, also called when the API returns 401); client component owning `BoardData` in `useState`. Loads the board on mount ("Loading board..." until then). Every change (move, add, edit, delete) saves the full board via `update()`; saves are chained on a ref so they run in order. Column renames update state on each keystroke but save on blur. A failed save shows an error message. Renders `ChatSidebar` beside the board; its `handleChat` waits for queued saves (so the AI sees the current board), calls `sendChat`, and shows any returned board with `setBoard` only (the backend already saved it). The outer wrapper uses `overflow-clip`, not `overflow-hidden`, so the sticky sidebar works. Columns use `auto-cols-[minmax(180px,1fr)]` and scroll horizontally when narrow. Handles drag start/end (`DndContext`, `PointerSensor` with 6px activation distance, `closestCorners`), column rename, add, edit and delete card. Renders header and a `DragOverlay`.
- `ChatSidebar` - collapsible AI chat (`aside` labelled "AI chat"; "Hide" / "AI" buttons). Owns the messages (`user` / `assistant`), sends `onSend(message, history)` where history is the earlier conversation, shows "Thinking..." and disables the input while waiting, and shows an error (not added to history) if the request fails.
- `KanbanColumn` - droppable column (`useDroppable`, id = column id) with an inline title input (`onRename` per keystroke, `onRenameDone` on blur), a `SortableContext` of cards, and `NewCardForm`.
- `KanbanCard` - sortable card (`useSortable`, id = card id) with Edit and Remove buttons in a row under the text. Edit swaps in an inline form (title required, details; empty details become "No details yet."). While editing, the dnd-kit attributes and listeners are not spread onto the card: they carry `role="button"` and, with `disabled`, `aria-disabled`, which makes Playwright treat the inputs as disabled.
- `KanbanCardPreview` - static card rendered in the drag overlay.
- `NewCardForm` - toggled form with title (required) and details; empty details become "No details yet."

## Test hooks

`data-testid="column-<columnId>"` and `data-testid="card-<cardId>"`; column title input has `aria-label="Column title"`; edit and delete buttons have `aria-label="Edit <title>"` / `"Delete <title>"`; edit form fields have `aria-label="Card title"` / `"Card details"`; chat input has `aria-label="Chat message"`, chat bubbles `data-testid="chat-user"` / `"chat-assistant"`, toggle buttons `aria-label="Close chat"` / `"Open chat"`.

## Tests

- Infrastructure (Node's built-in test runner): `npm run test:e2e:infra` checks temporary-directory ownership, CLI arguments, failure cleanup, external consent and direct-CLI configuration guards without starting application servers.
- Unit (Vitest + Testing Library, jsdom): `src/lib/kanban.test.ts`, `src/components/KanbanBoard.test.tsx`, `src/components/LoginForm.test.tsx`, `src/components/ChatSidebar.test.tsx` (`onSend` mocked; board and login tests stub `fetch`, board tests assert the `PUT` and `/api/chat` payloads). jsdom lacks `Element.scrollTo`, so the chat list scrolls by setting `scrollTop`. dnd-kit renders a hidden `role="status"` live region, so locate messages by text. Run `npm run test:unit`.
- E2E (Playwright, Chromium): `tests/auth.spec.ts`, `tests/kanban.spec.ts` (checks each change survives a reload), `tests/chat.spec.ts` (`/api/chat` mocked with `page.route`; no live provider request is needed). `tests/helpers.ts` `signInWithSeedBoard` signs in and replaces the `user` board with `seedBoard` via `PUT /api/board`. Tests share that board within one run, so `workers: 1`. Next.js renders its own hidden `role="alert"` route announcer, so locate the login error by text, not role.

Run E2E from `frontend/` through the npm wrapper, including filtered selections:

```text
npm run test:e2e
npm run test:e2e -- -g "adds a card"
```

`scripts/run-e2e.mjs` owns a fresh temporary directory for every ordinary invocation and passes its absolute database path as `E2E_DB_PATH`. Playwright uses that path as the backend's `DB_PATH`, overriding inherited development paths. It starts FastAPI on `127.0.0.1:8001` and Next.js on `127.0.0.1:3000`, with `BACKEND_URL` pointing at the owned backend. Both servers have `reuseExistingServer: false`; occupied ports fail instead of attaching to another app. After Playwright stops its owned servers and its CLI closes, the wrapper removes only its run directory, on successful and failed runs. Direct `npx playwright test` in ordinary mode fails without the wrapper's absolute internal path; use the npm entry point rather than supplying a development database.

For external mode, deliberately choose a disposable instance and set both `E2E_BASE_URL` and exactly `E2E_ALLOW_BOARD_RESET=1`. Without that exact flag, the wrapper and configuration reject the target before any request. The flag permits destructive board resets; it does not establish that an instance is disposable. Do not target the developer's normal app or volume. For example, in PowerShell:

```powershell
$env:E2E_BASE_URL = "http://127.0.0.1:18084"
$env:E2E_ALLOW_BOARD_RESET = "1"
try { npm run test:e2e }
finally {
    Remove-Item Env:E2E_BASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_ALLOW_BOARD_RESET -ErrorAction SilentlyContinue
}
```

On Mac/Linux, use `E2E_BASE_URL=http://127.0.0.1:18084 E2E_ALLOW_BOARD_RESET=1 npm run test:e2e`. External mode starts no local servers, allocates no local test database, and removes no external resources; their creator owns cleanup. Keep deterministic checks independent of the real `.env` and provider keys.

Windows console Ctrl+C cleanup has not been established: a PowerShell pseudoterminal interruption stopped the owned servers but retained its reported temporary directory. Normal success, test failure and server-startup failure cleanup passed. Forced process/console termination or power loss can bypass asynchronous cleanup; identify any retained directory by the runner's printed path.
