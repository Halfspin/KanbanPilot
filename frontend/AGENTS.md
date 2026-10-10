# Frontend

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, `@dnd-kit` for drag and drop. Currently a frontend-only demo: all board state lives in memory and resets on reload.

## Layout

- `src/app/layout.tsx` - root layout, loads Space Grotesk (`--font-display`) and Manrope (`--font-body`) via `next/font/google`.
- `src/app/page.tsx` - renders `KanbanBoard`.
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

- `KanbanBoard` - client component owning `BoardData` in `useState`. Handles drag start/end (`DndContext`, `PointerSensor` with 6px activation distance, `closestCorners`), column rename, add card, delete card. Renders header and a `DragOverlay`.
- `KanbanColumn` - droppable column (`useDroppable`, id = column id) with an inline title input (renames on every keystroke), a `SortableContext` of cards, and `NewCardForm`.
- `KanbanCard` - sortable card (`useSortable`, id = card id) with a Remove button.
- `KanbanCardPreview` - static card rendered in the drag overlay.
- `NewCardForm` - toggled form with title (required) and details; empty details become "No details yet."

Not yet implemented: editing an existing card's title/details.

## Test hooks

`data-testid="column-<columnId>"` and `data-testid="card-<cardId>"`; column title input has `aria-label="Column title"`; delete button has `aria-label="Delete <title>"`.

## Tests

- Unit (Vitest + Testing Library, jsdom): `src/lib/kanban.test.ts`, `src/components/KanbanBoard.test.tsx`. Run `npm run test:unit`.
- E2E (Playwright, Chromium): `tests/kanban.spec.ts`. Run `npm run test:e2e`; it starts `next dev` on 127.0.0.1:3000.
