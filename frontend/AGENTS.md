# Frontend

Development setup is in `README.md`; final isolated source/container verification is in `../docs/Part6_Integrated_Verification.md`. Development rewrites use backend port 8000, while ordinary E2E owns backend 8001.

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, `@dnd-kit` for drag and drop. Built as a static export (`output: "export"`) that FastAPI serves in Docker. Sign-in goes through the backend session; the board is loaded from and saved to the backend (`GET`/`PUT /api/board`).

`next.config.ts` exports a function of the build phase: builds get `output: "export"` (to `out/`); `next dev` instead rewrites `/api/*` to `BACKEND_URL` (default `http://127.0.0.1:8000`). No Next.js server features (API routes, middleware, server actions, `next start`).

## Layout

- `src/app/layout.tsx` - root layout, loads Space Grotesk (`--font-display`) and Manrope (`--font-body`) via `next/font/google`.
- `src/app/page.tsx` - owns auth: shows session checking and reloadable connection errors, `LoginForm` only after a confirmed signed-out result, otherwise `KanbanBoard`. Clears auth after successful explicit logout or directly through the separate protected-session expiry callback. Obsolete session-check effects are ignored.
- `src/lib/api.ts` - fetch helpers for the backend. `getMe` returns null only for 401; `login` returns false only for 401; `logout` resolves only on HTTP success. Other unsuccessful statuses throw `ApiError` (with `status`), as do protected board/chat routes. Network/parse rejections remain errors for the UI to catch.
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

- `LoginForm` - catches login failures, retains credentials and distinguishes invalid credentials from connection/server errors. A synchronous pending guard and disabled controls prevent duplicate submissions. Can show a session-expiry notice.
- `KanbanBoard` - takes promise-returning `onLogout` and separate `onSessionExpired`. Owns visible state plus latest, acknowledged and last-enqueued immutable board snapshots. Full-board saves run in order; failure settlement never counts as acknowledgment. Rename typing updates the latest snapshot and blur enrolls it once. Retry save queues the latest board only when no save/operation is pending. Only acknowledgment of the current snapshot clears the save error; a later full-board save can recover an earlier failure.
- Before chat/logout, the board synchronously locks mutation and enrollment, includes any unblurred rename, captures/drains the queue and checks acknowledgment. Failed persistence prevents the dependent request. The lock lasts through the dependent response. Child controls and drag hooks are disabled and callbacks independently guard the lock; an active drag is invalidated so its late end cannot move a card after unlock. Add/editor drafts remain in component state. Open existing-card editors register synchronously and prevent chat until saved/canceled, because an AI move/deletion could otherwise unmount their drafts.
- An AI board is already persisted by the backend: apply it to all snapshots without another PUT. Explicit logout failures keep the board/drafts mounted with an auth error. Protected GET/PUT/chat 401 invalidates the board lifetime and clears auth immediately without calling logout. Every load/save/chat captures its lifetime; obsolete completions and unstarted saves are ignored. Do not reactivate an old lifetime during Strict Mode setup. Already accepted backend writes cannot be canceled by these guards.
- Board layout retains `overflow-clip` for the sticky sidebar and horizontally scrolling fixed columns. `DndContext` uses a 6px pointer activation distance with `closestCorners`; keyboard targets use `closestCenter`, excluding populated column wrappers so they do not compete with their cards.
- Keyboard movement: Tab to the card, Space/Enter to pick up/drop, arrows to reorder or move to an adjacent column, Escape to cancel without saving. `src/lib/keyboardCoordinates.ts` follows board/card order and measured centers, including empty columns and horizontal scrolling. The stock sortable getter was tested and skipped an adjacent empty column because its tall wrapper lost to shorter card/overlay geometry. Both sensors share the existing final-drop save and operation guards. Cancellation clears active gesture/overlay state; chat/logout invalidation prevents a late drop after unlock.
- `ChatSidebar` - collapsible AI chat (`aside` labelled "AI chat"; "Hide" / "AI" buttons). Owns history and request errors, sends promise-returning `onSend(message, history)`, and observes the board lock plus its own synchronous pending guard. `BoardOperationError` exposes fixed prerequisite/busy messages; other failures show fixed connection wording. Reading/scrolling and sidebar visibility remain available while locked.
- `KanbanColumn` - droppable column (`useDroppable`, id = column id) with an inline title input (`onRename` per keystroke, `onRenameDone` on blur), a `SortableContext` of cards, and `NewCardForm`.
- `KanbanCard` - sortable card (`useSortable`, id = card id) with Edit and Remove buttons in a row under the text. The article registers both node and activator refs using `useCombinedRefs`; nested buttons must not activate keyboard dragging. Edit swaps in an inline form (title required, details; empty details become "No details yet."). While editing, the dnd-kit attributes and listeners are not spread onto the card: they carry `role="button"` and, with `disabled`, `aria-disabled`, which makes Playwright treat the inputs as disabled. Built-in dnd-kit focus restoration keeps the card usable after cross-column remounts and cancellation.
- `KanbanCardPreview` - static card rendered in the drag overlay.
- `NewCardForm` - toggled form with title (required) and details; empty details become "No details yet."

## Test hooks

`data-testid="column-<columnId>"` and `data-testid="card-<cardId>"`; column title input has `aria-label="Column title"`; edit and delete buttons have `aria-label="Edit <title>"` / `"Delete <title>"`; edit form fields have `aria-label="Card title"` / `"Card details"`; chat input has `aria-label="Chat message"`, chat bubbles `data-testid="chat-user"` / `"chat-assistant"`, toggle buttons `aria-label="Close chat"` / `"Open chat"`.

The active preview has `data-testid="drag-overlay"`. Keyboard browser cases follow Tab order, await measured target announcements before dropping, inspect exact PUT payloads/responses and reload persisted data. A new gesture's overlay/initial target can render before the sensor's deferred document listener attaches. The Chromium activation helper waits for both the measured target and the additional document keydown listener, using read-only CDP inspection; it adds no fixed sleep or application instrumentation. This helper is specific to the configured Chromium project. Geometry/collision unit tests supplement browser coverage and cannot replace it.

## Tests

- Lint: `npm run lint` uses current Oxlint with native Next.js, React, accessibility, import and TypeScript rules in `.oxlintrc.json`, plus `oxlint-tsgolint` for deprecated APIs. Warnings fail the command. `npm run typecheck` runs TypeScript 7. The migration mappings and exceptions are recorded in `docs/Part3_Dependency_Update.md`; do not restore an end-of-life ESLint release or bypass peer conflicts.
- Vitest configuration is `vitest.config.mts`, using ESM and an `import.meta.url` alias. Coverage explicitly includes application source and excludes test helpers/test files; `npm run test:unit -- --coverage` exercises the matching V8 coverage package.
- Infrastructure (Node's built-in test runner): `npm run test:e2e:infra` checks temporary-directory ownership, CLI arguments, failure cleanup, external consent and direct-CLI configuration guards without starting application servers.
- Unit (Vitest + Testing Library, jsdom): existing kanban/component tests plus `src/lib/api.test.ts`, `src/app/page.test.tsx` and `src/components/BoardLifecycle.test.tsx`. Lifecycle tests gate ordered responses with `src/test/deferred.ts`; a simulated server commits only successful PUT payloads. Cover same-tick guards, both lock phases, failure/retry, drafts, expiry and Strict Mode/obsolete responses without sleeps. `src/test/setup.ts` declares Vitest globals and imports the Vitest matcher extension. dnd-kit renders a hidden status region, so locate board messages by text. Run `npm run test:unit`.
- E2E (Playwright, Chromium): `tests/auth.spec.ts`, `kanban.spec.ts`, `chat.spec.ts` and `reliability.spec.ts`. Gate real disposable-backend saves, inspect the stored board before dependent operations, and verify reload/re-login persistence, failed requests, focused blur and pointer locking. Mock every chat; when returning a board, the fixture writes it to the disposable backend before replying. Fixture writes do not count as browser PUTs. `signInWithSeedBoard` resets the test board via PUT; tests share it, so `workers: 1`. Next.js has a hidden route-announcer alert, so locate login errors by text.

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

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
