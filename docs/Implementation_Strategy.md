# Implementation Strategy

Prepared on 11 October 2026 against commit `d95174f3e526384322e948f1102098c211640bfe`.

This strategy reconciles the Codex review and Claude comments in [Code_Review.md](Code_Review.md) with [PLAN.md](PLAN.md) and [AGENTS.md](../AGENTS.md). Relevant application code, tests, configuration and documentation were inspected. The review's reported test results and dependency versions are historical evidence; the full suite and dependency audits were not rerun for this document. All implementation actions below remain open.

Only this strategy document was changed. Its repository no-emoji check passed; no live provider calls or application-data changes were made.

## Recommendation

Address all 13 findings while retaining the approved MVP architecture: static Next.js export served by FastAPI, SQLite whole-board JSON, one board per user, local Docker deployment and OpenRouter's `openai/gpt-oss-120b` model.

Codex identifies valid defects. Claude correctly argues for small fixes, particularly the frontend AI lock, one backend id invariant, reply sanitization and a narrowly handled configuration error. However, three simplifications need strengthening: a resolved save queue does not establish successful persistence; reload should not be the only recovery from failed saves; and documentation alone cannot prevent browser tests from overwriting a real board.

Keep the review's priorities. A short request window does not reduce the consequence of lost edits in CR-04, and AI-generated ids make CR-08 reachable through an intended workflow. CR-10 enforces an explicit requirement. Debating their priority labels should not delay their small fixes.

## Decisions on each finding

| Finding | Decision | Implementation batch |
| --- | --- | --- |
| CR-01, P1: AI overwrites manual edits | Accept both reviews' frontend lock, covering the entire save-wait and chat cycle. Defer backend revisions under the accepted single-tab limitation. | 2 |
| CR-02, P1: network exposure | Bind both start scripts to `127.0.0.1`. Keep the container's internal listener unchanged. | 1 |
| CR-03, P2: failed save permits chat | Track successful persistence of the latest board. Add one manual retry of that board; block chat until persistence succeeds. A failure flag plus forced reload is incomplete recovery. | 2 |
| CR-04, P2: logout loses queued edits | Lock editing before waiting, require successful saves, then request logout. Awaiting the existing caught queue alone is insufficient. | 2 |
| CR-05, P2: E2E overwrites real data | Use a fresh database and owned servers. Require explicit opt-in before an external test target can be reset. Reject Claude's documentation-only external safeguard. | 1 |
| CR-06, P2: outdated dependencies | Verify current stable releases and advisories at implementation time. Update related packages together and validate the locked installation. | 3 |
| CR-07, P2: auth failures | Catch errors, distinguish 401 from server failure, show loading/error states and clear auth only when justified. Reload is sufficient recovery for the initial session check; login/logout can be retried through their existing controls. | 2 |
| CR-08, P2: card/column id collision | Add the disjoint-id invariant to the existing `BoardData` validator, protecting PUT and AI conversion. | 4 |
| CR-09, P2: keyboard movement | Add the standard keyboard sensor, then prove reorder, cross-column movement and cancellation in this layout. | 5 |
| CR-10, P2: assistant reply emojis | Strip the project's prohibited characters from assistant replies using the same definition as the repository scan. Preserve user/card content. | 4 |
| CR-11, P3: empty-board contradiction | Permit deleting the final card while explicitly preserving cards the user did not request deleting. | 4 |
| CR-12, P3: missing AI key | Explicitly reject a missing or empty OpenRouter key before constructing the SDK client. Use the existing friendly chat failure path. | 4 |
| CR-13, P3: inaccurate guidance | Correct credentials, supported capabilities, development startup and database enforcement descriptions. | 6 |

## Batch 1: Local deployment and safe browser tests

Implement CR-02 immediately and complete CR-05 before running the browser suite or adding browser regressions.

**Files:** `scripts/start.sh`, `scripts/start.ps1`, `frontend/playwright.config.ts`, test setup/cleanup if needed, and the E2E guidance in `frontend/AGENTS.md`.

- Publish `127.0.0.1:PORT:8000` in the shell script and `127.0.0.1:${port}:8000` in PowerShell. Preserve the custom-port option and persistent production volume. Docker documents the difference between unspecified host bindings and loopback bindings in its [port publishing guide](https://docs.docker.com/engine/network/port-publishing/).
- Allocate one temporary directory per E2E invocation and pass an absolute, disposable `DB_PATH` to the backend. All tests in that run may share its database because `workers: 1` is already appropriate. Stop owned servers before removing the temporary directory, including on Windows.
- Set `reuseExistingServer: false` for both backend and frontend. Reusing Next.js can still send requests to a different backend through its existing rewrite configuration. An occupied port should fail visibly.
- Retain `E2E_BASE_URL` for container testing, but reject configuration before any requests unless an explicit flag such as `E2E_ALLOW_BOARD_RESET=1` accompanies it. Document that the opted-in target must be disposable and that tests replace its board. The flag acknowledges destruction; it does not prove the target is disposable.

**Acceptance:** run ordinary E2E against the temporary database; verify an independent development-fixture database with a sentinel board remains unchanged. Verify occupied ports and an external URL without opt-in fail before reset. Inspect a separately named test container's published address and confirm access through localhost.

Do not validate by running the existing start scripts against the developer's application: they replace `pm-app`. Use a distinct test container, image and disposable volume; preserve `pm-app`, `pm-data` and normal development databases.

## Batch 2: Save, chat, logout and authentication lifecycle

Implement CR-01, CR-03 and CR-04 together, with the related CR-07 auth changes. These share state ownership and error handling; separate partial fixes would leave the demonstrated data-loss paths open.

**Files:** `frontend/src/components/KanbanBoard.tsx`, `KanbanColumn.tsx`, `KanbanCard.tsx`, `NewCardForm.tsx`, `ChatSidebar.tsx`, `LoginForm.tsx`, `frontend/src/app/page.tsx`, `frontend/src/lib/api.ts` and focused tests.

### Shared persistence checkpoint

Retain serial whole-board saves. Track the latest visible board snapshot and the latest successfully saved snapshot, or an equivalent explicit success result. Queue settlement alone cannot represent persistence because the current error handler resolves normally after failure.

A failed request must remain visible and block dependent actions. A successful later save of the complete current board resolves an earlier failure because it includes all current edits. Clear the save error only after that latest snapshot is acknowledged. Read the completed outcome after awaiting the queue; a React state value captured before the wait can be stale.

Add a single **Retry save** action to the existing error area. It enqueues the latest full board through the same save queue. Preserve local edits on failure. Reload remains an explicit way to return to the stored board, with wording explaining that unsaved changes will be lost. Automatic retries, background synchronization and a general persistence framework are unnecessary.

### Shared operation lock

`KanbanBoard` should own a small pending-operation state for chat or logout, with a synchronous guard for mutation callbacks. Acquire it before the first asynchronous wait and release it on every success or failure path. Pass a disabled prop to the existing child components rather than introducing a global store.

The lock must cover pointer and keyboard drag, rename inputs, add/edit/delete buttons, already-open forms, submission handlers and **Retry save**. Disable the relevant drag hooks and guard callbacks as well as rendering disabled controls. Once the checkpoint is captured, no UI action may append a save until the operation settles; guard every persistence-enqueue entry point accordingly. Block chat during logout and logout during chat. Show a short status explaining the temporary lock using the existing color scheme.

Column renames need special care: their value changes before the blur-triggered save. Include any pending rename in the checkpoint before capturing the queue, even if disabling the input causes blur. Do not let a delayed blur enqueue another save after the checkpoint. Card/add form text remains an unsubmitted draft until the user saves it; the lock must not silently submit it.

### Chat sequence

1. Acquire the operation lock and include any pending column rename in the save checkpoint.
2. Drain the frozen save queue and require the latest visible board to be successfully stored. If saving failed, show the save error and send no chat request.
3. Call `/api/chat` while all mutation paths and logout remain locked.
4. Apply a returned board with `setBoard`, record it as saved and display the reply. The backend already persisted it; do not enqueue a redundant PUT.
5. Release the lock in `finally`, including network errors and friendly backend replies with `board: null`.

The frontend lock protects the intended single-tab workflow. Other tabs and direct API callers can still replace a board during AI processing; keep that limitation explicit. An atomic revision check or operation-based AI protocol would be a separate future change.

### Logout and session expiry

Explicit logout acquires the same lock, drains/checks saves and calls `/api/logout` only after successful persistence. Keep the board mounted when saving or logout fails, show the cause and permit recovery. Update the callback contract to return a promise so the board can await and handle logout failure. Clear the username only after a successful logout response.

Separate confirmed session expiry from user-requested logout. The board currently calls `onLogout` for both. A 401 from an authenticated API should clear local auth through an `onSessionExpired` callback, without entering the save-before-logout flow or issuing a recursive logout request. Retrying an expired session's queue cannot recover its edits; do not pretend they were saved.

For CR-07, apply the existing `ApiError` convention consistently:

- `/api/me`: only 401 means signed out. Show a visible session-check state; network failures and other unsuccessful statuses show an error with a reload instruction.
- Login: 401 means invalid credentials. Network/server errors show a connection error, retain entered values and allow resubmission.
- Logout: inspect the response status and catch errors; preserve signed-in UI on a failed explicit logout.

Use separate save, chat and auth messages so retrying one operation does not hide another failure.

**Acceptance:** use deferred promises or intercepted requests, not timing sleeps. Hold the first of two saves, start chat or logout, verify no dependent request occurs early and no new mutation is allowed, then complete both saves. Fail the latest save and verify chat/logout remain blocked; retry the latest board and verify recovery. Retry attempts while chat/logout is pending must enqueue no PUT. Also cover an earlier failed save followed by a successful later full-board save, an unblurred rename, open forms, repeated action attempts, chat success/failure, logout failure and confirmed 401. Assert saved payloads and persisted state, including after sign-in/reload. Cover rejected fetches and 500 responses for all three auth operations.

## Batch 3: Dependency updates

Handle CR-06 in a separate change so dependency migration failures can be distinguished from behavioral fixes.

**Files:** `frontend/package.json`, `frontend/package-lock.json` and configuration only where a verified migration requires it.

Start with `npm outdated`, registry metadata and `npm audit`. Select current stable releases and inspect peer dependencies, Node requirements and official migration notes. The review's version suggestions are not pins for this strategy; registry information must be checked when updating. The [npm outdated documentation](https://docs.npmjs.com/cli/v11/commands/npm-outdated/) explains the registry's `wanted` and `latest` results.

Update Next.js with `eslint-config-next`, React with React DOM, and Vitest with its matching coverage package and compatible Vite/plugin dependencies. Review other direct dependencies against AGENTS.md's current-library requirement. Regenerate the lockfile through npm and verify a clean `npm ci`, including the Node 24 Docker build stage. Keep static export and the existing frontend/backend boundary.

Avoid `npm audit fix --force` and manual lockfile surgery. Review remaining advisory dependency paths and exposure conditions. Record package versions, dates, applicability and any unresolved remediation in this document. Static production serving reduces exposure to Node server advisories; development/build exposure still matters. Follow the [npm audit guidance](https://docs.npmjs.com/cli/v11/commands/npm-audit/) when assessing results.

**Acceptance:** unit tests, lint, static build and isolated container E2E pass with the new lockfile. Every remaining advisory has an evidence-backed disposition; an audit count alone is not an exploitability assessment.

## Batch 4: Backend invariants and AI response handling

Group the small CR-08, CR-10, CR-11 and CR-12 changes with their focused backend tests.

**Files:** `backend/app/models.py`, `backend/app/ai.py`, `backend/app/main.py`, a small shared reply-policy helper if needed, `backend/tests/test_board.py`, `test_ai.py` and `test_no_emojis.py`.

- **CR-08:** require card ids and column ids to be disjoint in `BoardData.check_cards`. `AIBoard.to_board()` already constructs `BoardData`, so the same rule covers both sources. A colliding PUT must return 422; colliding AI output must follow the existing friendly failure path. Both must preserve the previously stored board.
- **CR-10:** share the existing prohibited-character pattern between runtime reply stripping and the repository scan. Sanitize only assistant replies before returning them. Keep normal text, user messages, card titles and details intact. Test with escaped Unicode code points so the tests themselves respect the repository rule. This implements the project's existing character policy; it does not require a new Unicode parsing dependency.
- **CR-11:** replace the unconditional empty-card prohibition with instructions to preserve cards the user did not ask to delete and allow an empty list when the last card is deleted. Add a mocked final-card deletion regression with fixed columns and empty `cardIds`, and verify persistence. The current tests do not contain that specific regression. Keep the existing provider exclusion unless new evidence supports changing it.
- **CR-12:** check the OpenRouter key for missing/empty values and raise `ValueError("OPENROUTER_API_KEY is not set")` before constructing `OpenAI`. Pass a verified, explicit key to the constructor. The installed SDK falls back to `OPENAI_API_KEY` when given `api_key=None`, confirming Claude's concern. Test with a dummy OpenAI key present and assert that neither client construction nor a provider request occurs. The existing route catch should log the identifiable cause, return its friendly reply with `board: null` and leave the database unchanged. Board/auth functionality must remain available without AI configuration.

**Acceptance:** focused validator/chat tests pass, including missing and empty keys, ordinary replies, prohibited characters, permitted card content and an empty valid board. Existing invalid-board and provider-error tests remain passing. No broad exception catch or schema migration is needed.

## Batch 5: Keyboard movement

Implement CR-09 after the operation lock is in place so keyboard movement follows the same mutation policy as pointer movement.

**Files:** `frontend/src/components/KanbanBoard.tsx`, card activation handling if necessary and `frontend/tests/kanban.spec.ts`.

Start with `KeyboardSensor` and `sortableKeyboardCoordinates` alongside the pointer sensor, as described by the [dnd-kit sortable documentation for the installed API](https://dndkit.com/legacy/presets/sortable/overview/). Add drag-cancellation cleanup so Escape clears the overlay and active-card state without saving.

Adding the sensor proves activation, not correct movement in a multi-column board. Validate populated and empty destination columns, within-column reorder and horizontal scrolling. Add a small board-aware coordinate getter only if focused tests demonstrate that the stock helper fails this layout. Verify Space/Enter in nested edit/delete controls and form inputs still performs their intended action.

**Acceptance:** keyboard-only browser tests observe the correct PUT payload and persistence after reload. Escape leaves the board unchanged and sends no PUT. Pointer movement and all mutation locks still work.

## Batch 6: Documentation and integrated validation

Complete CR-13 after behavior settles. Small documentation corrections may be made earlier, but final guidance must describe the implemented result.

- Root `README.md`: add `user` / `password`; remove the ownership/assignment claim; describe movement among the actual fixed, renameable columns. Keep setup short and use supported features only.
- `frontend/README.md`: include backend and frontend commands with working directories. The backend should run on the default rewrite target, `127.0.0.1:8000`; distinguish that from isolated E2E's backend port.
- `docs/DATABASE.md`: attribute structural and disjoint-id validation to Pydantic, and fixed column ids/order to route-level `same_columns`. Explain that future multiple-board support also requires board identifiers in queries, routes and UI selection; dropping `UNIQUE user_id` alone is insufficient.
- Relevant frontend/backend guidance: update lifecycle descriptions and test commands. After verification, mark the overwrite issue in `docs/FUTUREWORK.md` as addressed for the single-tab workflow and retain the concurrent-client limitation.

Record completed batches and actual validation results here. Keep `PLAN.md` as the historical MVP plan; its completed checkboxes do not establish completion of this remediation work.

Run the final checks once the focused regressions pass:

| Check | Execution and acceptance |
| --- | --- |
| Backend | From `backend/`, `uv run pytest -k "not test_live_"`. All non-live tests pass, including the repository emoji scan. Do not load `.env` for ordinary regressions. |
| Frontend | From `frontend/`, run unit tests, lint and production build. Investigate any failure's root cause before changing code. |
| Browser | Run E2E with owned development servers and a disposable DB, then against the static export in a separately named disposable container. Chat remains mocked. |
| Container | Confirm loopback publishing, login, board writes and persistence across replacement containers sharing only a test volume. Test default and custom host-port settings without replacing the user's app. |
| Scripts/setup | Parse both PowerShell scripts and check shell syntax. Verify documented startup on available platforms; record native Mac/Linux workflows as unverified if they cannot be exercised. |
| Dependencies | Record the refreshed audit and successful locked installation/build, including any remaining advisory dispositions. |
| Optional live AI | Only run deliberately against temporary data. Cover create/edit/move and final-card deletion. Current live tests run whenever a key exists, so explicitly exclude them in default regression commands. Give every new provider test the `test_live_` prefix so the exclusion also covers it. Report provider behavior separately from deterministic tests. |

Completion requires all 13 findings to have an implemented fix and recorded acceptance evidence. Historical passing tests, a disabled button alone or a settled promise queue do not close a finding.

## Scope retained for future work

No database normalization, new account system, multi-board feature, collaborative editing protocol, AI operation schema or general retry framework is required. Whole-board AI replacement still cannot prove that a structurally valid response changed only the requested content. The frontend lock also does not protect other clients. Revisit atomic board revisions or AI operations if that scope changes.

Keep the documented Google Fonts build-time network requirement. Offline fonts and broader deployment/authentication changes remain separate requirements. Preserve the approved colors, model/provider setup, uv packaging and persistence volume throughout remediation.
