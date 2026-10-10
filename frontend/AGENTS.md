# Frontend

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, `@dnd-kit` for drag and drop. Built as a static export (`output: "export"`) that FastAPI serves in Docker. Sign-in goes through the backend session; board state still lives in memory and resets on reload.

`next.config.ts` exports a function of the build phase: builds get `output: "export"` (to `out/`); `next dev` instead rewrites `/api/*` to `BACKEND_URL` (default `http://127.0.0.1:8000`). No Next.js server features (API routes, middleware, server actions, `next start`).

## Layout

- `src/app/layout.tsx` - root layout, loads Space Grotesk (`--font-display`) and Manrope (`--font-body`) via `next/font/google`.
- `src/app/page.tsx` - client component: calls `/api/me` on load, renders nothing while checking, `LoginForm` when signed out, otherwise `KanbanBoard` with a logout handler.
- `src/lib/api.ts` - fetch helpers for the backend (`getMe`, `login`, `logout`).
- `src/app/globals.css` - color scheme as CSS variables (`--accent-yellow`, `--primary-blue`, `--secondary-purple`, `--navy-dark`, `--gray-text`, plus `--surface`, `--stroke`, `--shadow`). Components reference these with Tailwind arbitrary values, e.g. `bg-[var(--primary-blue)]`. Note: Tailwind scans every file in `frontend/` (including this one) for class names, so never write invalid class-like placeholders here.
- `src/lib/kanban.ts` - data model, seed data and pure board logic.
- `src/components/` - UI components.

## Data model (`src/lib/kanban.ts`)

```ts
type Card = { id: string; title: string; details: string };
type Column = { id: string; title: string; cardIds: string[] };
type BoardData = { columns: Column[]; cards: Record<string, Card> };
```

Column order is the order of `columns`; card order within a column is `cardIds`. `initialData` seeds five columns (Backlog, Discovery, In Progress, Review, Done) and eight cards. `moveCard(columns, activeId, overId)` is a pure function handling reorder within a column, move across columns, and drop onto an empty column area. `createId(prefix)` generates ids.

## Components

- `LoginForm` - username/password form; calls `login()` and shows "Invalid username or password" on failure.
- `KanbanBoard` - takes `onLogout` (header "Log out" button); client component owning `BoardData` in `useState`. Handles drag start/end (`DndContext`, `PointerSensor` with 6px activation distance, `closestCorners`), column rename, add, edit and delete card. Renders header and a `DragOverlay`.
- `KanbanColumn` - droppable column (`useDroppable`, id = column id) with an inline title input (renames on every keystroke), a `SortableContext` of cards, and `NewCardForm`.
- `KanbanCard` - sortable card (`useSortable`, id = card id) with Edit and Remove buttons. Edit swaps in an inline form (title required, details; empty details become "No details yet."). While editing, the dnd-kit attributes and listeners are not spread onto the card: they carry `role="button"` and, with `disabled`, `aria-disabled`, which makes Playwright treat the inputs as disabled.
- `KanbanCardPreview` - static card rendered in the drag overlay.
- `NewCardForm` - toggled form with title (required) and details; empty details become "No details yet."

## Test hooks

`data-testid="column-<columnId>"` and `data-testid="card-<cardId>"`; column title input has `aria-label="Column title"`; edit and delete buttons have `aria-label="Edit <title>"` / `"Delete <title>"`; edit form fields have `aria-label="Card title"` / `"Card details"`.

## Tests

- Unit (Vitest + Testing Library, jsdom): `src/lib/kanban.test.ts`, `src/components/KanbanBoard.test.tsx`, `src/components/LoginForm.test.tsx` (stubs `fetch`). Run `npm run test:unit`.
- E2E (Playwright, Chromium): `tests/auth.spec.ts`, `tests/kanban.spec.ts` (signs in before each test). Run `npm run test:e2e`; it starts the backend on 127.0.0.1:8001 (via `uv`) and `next dev` on 127.0.0.1:3000 with `BACKEND_URL` pointing at it. Next.js renders its own hidden `role="alert"` route announcer, so locate the login error by text, not role. Set `E2E_BASE_URL` (e.g. `http://localhost:8080`) to test a running container instead; no dev server is started then.
