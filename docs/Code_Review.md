# Code Review

Reviewed on 10 October 2026 against commit `d95174f3e526384322e948f1102098c211640bfe` and the current working tree.

## Assessment

The MVP's main workflows work, and its architecture fits the requirements: a static Next.js frontend, a small FastAPI API, SQLite board documents, and one Docker image. Existing tests, lint, production build, and container browser tests pass. The principal problems are data loss around asynchronous saves and AI requests, unintended network exposure, and missing failure-path coverage.

There are **13 findings: 2 P1, 8 P2, and 3 P3**. Fix the P1 issues before using the app for important project data. The requested review changes only this report; the findings below remain open.

- **P1:** significant data loss or exposure in the intended local workflow; address first.
- **P2:** a functional, accessibility, dependency, or test-safety defect; address in the next maintenance pass.
- **P3:** configuration, documentation, or protocol cleanup with a narrower impact.

## Scope and method

Reviewed every tracked application source file, backend and frontend tests, manifests and lockfiles, frontend configuration, Dockerfile, start/stop scripts, ignore files, repository instructions, READMEs, and planning/database documents. Public SVGs and favicon were considered as static assets; generated files, installed dependencies, Git internals, local databases, and secret values were excluded. The untracked local tooling settings file was inspected as configuration and left unchanged.

Findings were checked against `AGENTS.md`, the completed `docs/PLAN.md`, and the deliberately limited local, single-user MVP. Evidence includes source tracing, temporary-database API probes, deferred-request component probes, Chromium request interception, dependency advisory checks, and disposable Docker containers. No live OpenRouter calls were made. The existing `pm-app` container and `pm-data` volume were not changed.

## Validation results

| Check | Result and scope |
| --- | --- |
| Backend pytest | **45 passed, 4 skipped**; all four live OpenRouter tests intentionally skipped. Used the existing virtual environment, a fresh temporary test directory, and disabled pytest cache writing. |
| Frontend unit tests | **23 passed** across four files. |
| Frontend lint | Passed. |
| Frontend production build | Passed, including TypeScript and static export. The initial restricted-network attempt failed fetching Google Fonts; the build passed with network access. |
| Chromium E2E, exported frontend served by FastAPI | **12 passed**, using a disposable database. |
| Docker build | Passed for a separate review image. Dependency-install layers were cached; the frontend build ran again in Linux. |
| Chromium E2E, fresh Docker image | **12 passed**, using a separate localhost-only container and its own database. Chat tests mock the AI endpoint. |
| Container runtime and persistence | Python 3.13.16 / SQLite 3.46.1; seed/write/read persisted across replacement of disposable containers sharing a review-only volume. No `/app/.env` or Node dependency directory in the runtime image. |
| Scripts | Both PowerShell files parsed successfully; both shell files passed `sh -n`. Native Mac/Linux/Windows start/stop workflows were source-reviewed, not run against the existing app. |
| npm dependency audit | **27 affected package entries:** 4 critical, 18 high, 4 moderate, 1 low. These are registry classifications, including dependency chains, not 27 proven exploitable application bugs. See CR-06. |
| Python runtime dependency audit | `pip-audit` reported no known vulnerabilities for the 21 applicable locked runtime packages. This does not establish that the dependencies are vulnerability-free. |
| Targeted probes | Confirmed stale AI replacement, failed-save/chat interaction, pending-save/logout loss, keyboard movement failure, auth failure UI, card/column id collisions, missing AI configuration, and runtime reply validation gaps. |

Initial uv/pytest attempts encountered sandbox access restrictions on existing cache/temp directories. Redirecting review artifacts to fresh temporary locations resolved them; those failures were environmental, not repository defects.

## Findings and actions

### CR-01 [P1] An AI response overwrites edits already saved while the request is pending

**Locations:** `backend/app/main.py:98-109`; `frontend/src/components/KanbanBoard.tsx:139-145`; `frontend/src/components/ChatSidebar.tsx:18-42,111-124`.

The backend reads a board, waits for the model, then unconditionally saves the complete returned board. The frontend waits for earlier saves before sending chat but continues allowing board mutations while the AI works, and later replaces its state with the AI response. Only the chat input is disabled.

**Verified sequence:** start a delayed mocked chat, change `card-2` through `PUT /api/board` while the model is blocked, receive HTTP 200 for that save, then release the AI response based on the old board. The previously accepted change disappears from the stored board. This affects one user in one tab and is already documented in `docs/FUTUREWORK.md`.

**Action:** for the MVP, share an AI-pending state with the board and disable all board mutations for the entire save-wait/chat cycle, including drag, column rename, card forms, and open editors. If backend callers also need protection, compare a board revision atomically before committing an AI replacement. Returning and applying operations is a larger future change and is unnecessary for the simplest single-tab fix.

**Acceptance:** hold a chat response open in a regression test; verify every mutation path is disabled until success or failure and edits resume afterward. Any revision-based backend solution must preserve the manual edit and reject the stale replacement.

### CR-02 [P1] The local app is published on every host network interface

**Locations:** `scripts/start.sh:7`; `scripts/start.ps1:6`.

Both scripts publish `PORT:8000` without a host IP. Inspection of the existing container confirmed `0.0.0.0:8080` and `[::]:8080`. Docker's documented default is to bind published ports to all host addresses. Other machines that can reach the host can therefore access an app using the prescribed public `user` / `password` credentials, alter its board, and initiate paid OpenRouter requests. Actual reachability still depends on the host firewall and network. [Docker port publishing documentation](https://docs.docker.com/engine/network/port-publishing/)

**Action:** publish `127.0.0.1:PORT:8000` in both scripts. This makes the deployment match its local-only requirement without expanding the MVP's authentication system.

**Acceptance:** inspect a fresh container and require a localhost binding; confirm browser/API access through localhost. The review's separate container used that binding successfully.

### CR-03 [P2] A failed save is treated as a successful prerequisite for chat

**Locations:** `frontend/src/components/KanbanBoard.tsx:37-43,61-67,139-145`.

`persist()` catches a failed save with `handleFailure`, which returns normally. The queue therefore resolves even when the visible board differs from the database. `handleChat()` awaits that resolved queue and sends the request against the older persisted board.

**Verified sequence:** delete `card-1`, return HTTP 500 for its PUT, then submit chat without making any further edits. A mocked AI response based on the unchanged server board restores the deleted card. This is separate from CR-01: no edit occurs during the model request.

**Action:** track whether the current board has been successfully saved. Block chat after a failed save until the latest board is successfully retried or the user explicitly reloads/discards it. Keep serialization of saves, but do not interpret a caught error as proof of persistence. Clear the save error after recovery.

**Acceptance:** fail a PUT, then attempt chat; no chat request should be sent against stale data. Verify a successful retry allows chat and contains the latest changes.

### CR-04 [P2] Logging out discards queued edits

**Locations:** `frontend/src/components/KanbanBoard.tsx:61-67,179-184`; `frontend/src/app/page.tsx:16-19`.

The logout button clears the session and unmounts the board without coordinating with its save queue. Queued promises continue running after unmount, but their later requests no longer have an authenticated session.

**Verified sequence:** delete the first card with its PUT held open, delete a second card so its PUT is queued, then log out. After the first PUT completes, the second request runs with the cleared session and receives 401. The second card remains in the database even though the UI had removed it. The orphaned queue also invokes logout again.

**Action:** prevent logout until pending changes have been saved, or have the logout flow await the queue and handle a failed save visibly before clearing the session. Coordinate active chat with the same lifecycle policy. Do not rely solely on component unmounting to end queued work.

**Acceptance:** delay the first of two edits, click logout, and confirm both edits persist before logout completes. Test the failed-save path as well.

### CR-05 [P2] Ordinary E2E execution can replace a developer's real board

**Locations:** `frontend/playwright.config.ts:24-33`; `frontend/tests/helpers.ts:4-16`.

The default backend command has no test-specific `DB_PATH`; its working directory resolves the default database to `backend/data/app.db`. Both configured servers may reuse an existing server. The helper then replaces the complete `user` board with seed data before every Kanban/chat test. `E2E_BASE_URL` can similarly target a persistent container. The destructive reset is documented in internal guidance, but the default test command still permits it.

**Action:** give each test run a disposable database, own its test servers, and disable server reuse for that path. Require an explicit destructive-test opt-in for an external target, or document and enforce that it must be a disposable instance. A single worker remains appropriate for the shared test board.

**Acceptance:** create a sentinel board in the normal development database, run the ordinary E2E command, and verify the sentinel is untouched. The review avoided this issue with separate instances and databases.

### CR-06 [P2] Frontend dependencies remain behind published security fixes

**Locations:** `frontend/package.json:20-22,34-40`; `frontend/package-lock.json`.

The lockfile resolves Next.js 16.1.6, React/React DOM 19.2.3, Vitest 3.2.4, Vite 7.3.1, and Tinypool 1.1.1. The npm audit returned the package-level counts recorded above. Registry checks on the review date reported stable Next.js/eslint-config-next 16.4.0, React 19.3.0, and Vitest 5.0.3, so the frontend also falls behind the project's current-library requirement.

**Exposure assessment:** the production image runs Python and static files, with no Next.js server, image optimizer, Vitest UI, or Node dependency tree. Many reported server vulnerabilities consequently lack a production entry point here. Development and build tools still warrant updates. For example, the published Next.js Windows server advisory covers this locked version, while the Vitest advisory requires its UI/API or browser mode under the documented conditions; this repo's ordinary tests use `vitest run` and jsdom. Tinypool's advisory also requires an upstream prototype-pollution path, which was not established in this application. These distinctions prevent equating audit severity with demonstrated runtime exploitability. [Next.js advisory](https://github.com/vercel/next.js/security/advisories/GHSA-p293-qw3h-jr36), [Vitest advisory](https://github.com/vitest-dev/vitest/security/advisories/GHSA-5xrq-8626-4rwp), [Tinypool advisory](https://github.com/tinylibs/tinypool/security/advisories/GHSA-85c8-ppgw-ccpr)

**Action:** update Next.js and its matching ESLint configuration together, React and React DOM together, and Vitest with its coverage/plugin dependencies; regenerate the lockfile and review remaining transitive advisories. Choose compatible current stable releases and review migration requirements. Avoid blindly using `npm audit fix --force`: its suggested ESLint fix included a downgrade to the Next.js 14 configuration.

**Acceptance:** rerun audit, unit tests, lint, build, and isolated container E2E. Document the applicability of any remaining advisory rather than accepting or suppressing it without analysis.

### CR-07 [P2] Authentication failures can produce a blank screen or a false logout

**Locations:** `frontend/src/app/page.tsx:12-22`; `frontend/src/lib/api.ts:9-28`; `frontend/src/components/LoginForm.tsx:14-21`.

Session checking and login have no rejection handlers. `getMe()` treats every non-success HTTP status as signed out, including server errors. `logout()` does not inspect its response status, so the page announces a signed-out state even if the session was not cleared.

**Verified in Chromium:** abort `/api/me` and the page remains empty with an unhandled `Failed to fetch`; abort `/api/login` and the form presents no error. Return HTTP 500 for `/api/logout` and the login screen appears, but reloading restores the authenticated board because the cookie remains valid.

**Action:** apply the existing `ApiError` convention consistently to auth calls. Treat 401 from `/api/me` as signed out, show a recoverable error for network/server failures, catch login/logout rejections, and change auth state only after successful logout. Add a visible session-check/loading state and a retry path.

**Acceptance:** cover rejected fetches and 500 responses for each auth operation; require an actionable message, no unhandled rejection, and accurate session state.

### CR-08 [P2] Validated cards can share identifiers with columns and break movement

**Locations:** `backend/app/models.py:20-29,43-47`; `frontend/src/lib/kanban.ts:19-27`; `frontend/src/components/KanbanColumn.tsx:27`; `frontend/src/components/KanbanCard.tsx:18-19`.

The backend checks card placement and dictionary keys but accepts a card id equal to a column id. Drag/drop uses those ids in the same context, and `findColumnId()` checks column ids before card membership.

**Verified sequence:** add a card keyed/id'd `col-backlog` to Discovery. `PUT /api/board` returns 200 and persists it. Movement logic identifies it as the Backlog column rather than the card in Discovery, and the drag/drop identifiers collide. AI conversion inherits the same missing invariant.

**Action:** enforce disjoint card and column ids in `BoardData`, which protects both PUT and AI conversion. This is simpler than adding a second frontend identity scheme for the MVP.

**Acceptance:** reject a colliding PUT with 422 and preserve the saved board. Reject a mocked AI collision through the existing friendly-error path. Retain tests for valid ids and movement.

### CR-09 [P2] Keyboard users cannot move cards

**Locations:** `frontend/src/components/KanbanBoard.tsx:31-35,218-222`; `frontend/src/components/KanbanCard.tsx:50`.

Supplying only `PointerSensor` replaces dnd-kit's default sensor set. Cards are focusable and expose its sortable button semantics/instructions, but no keyboard sensor is registered, leaving the central move-card operation unavailable through the keyboard.

**Verified sequence:** focus a card and press Space, ArrowRight, Space. No drag starts, no PUT is sent, and the card remains in Backlog.

**Action:** register `KeyboardSensor` with the sortable keyboard coordinate getter alongside the pointer sensor. Ensure the chosen coordinates support movement within and across columns and that editing controls still work normally.

**Acceptance:** a keyboard-only test moves and reorders a card, observes the correct saved payload, and confirms the result after reload. Test cancellation with Escape.

### CR-10 [P2] The prohibition on assistant emojis is only a prompt instruction

**Locations:** `backend/app/ai.py:11`; `backend/app/models.py:50-52`; `backend/app/main.py:110`; `backend/tests/test_no_emojis.py:21-26`.

The prompt requests plain replies, but `ChatResult.reply` accepts any string and the route returns it unchanged. The repository scan checks file contents; it cannot enforce the explicit rule for generated assistant answers.

**Verified sequence:** return a valid mocked `ChatResult` containing code point `U+1F600`. The API returns 200 with that character intact. No live-model violation was asserted.

**Action:** validate or remove prohibited emoji characters from the assistant reply before returning it. Keep the policy focused on assistant replies: user-entered UI/card content is allowed by the requirements. Use a small shared policy helper if tests and runtime enforcement need the same definition.

**Acceptance:** mock prohibited reply characters and require none to reach the client; ordinary text and permitted user/card content must remain intact.

### CR-11 [P3] The AI prompt forbids an otherwise valid empty board

**Location:** `backend/app/ai.py:15-20`.

The prompt allows deleting cards but says never to return an empty `cards` list. Deleting the final card necessarily conflicts with that instruction. The board models and route correctly accept an empty card set with the fixed columns retained; a mocked response with zero cards was accepted and saved.

**Action:** allow an empty list when the requested operation leaves no cards. Prohibit omission of cards that should remain, rather than prohibiting every empty result.

**Acceptance:** retain a mocked final-card deletion test and add the scenario to optional live-model checks. The prompt contradiction is proven; actual model behavior for this scenario was not tested.

### CR-12 [P3] A missing API key produces an unhandled configuration error

**Locations:** `backend/app/ai.py:31-32`; `backend/app/main.py:100-107`.

`os.environ["OPENROUTER_API_KEY"]` raises `KeyError` when the key is missing, which is outside the route's caught exceptions. An authenticated temporary-database probe returned HTTP 500. This affects misconfigured environments; the README correctly requires the key for the documented container setup.

**Action:** either report missing AI configuration explicitly at startup or convert it into the supported friendly chat failure. Keep an identifiable server-side cause and leave the board unchanged; do not broaden handling to swallow every exception.

**Acceptance:** unset the variable and assert the chosen clear startup/chat behavior, no provider request, and no board mutation.

### CR-13 [P3] Setup and database guidance contain omissions and unsupported claims

**Locations:** `README.md:11,16-28`; `frontend/README.md:5-8`; `docs/DATABASE.md:32,62`; `backend/app/db.py:107-118`.

The root README omits the required `user` / `password` credentials and advertises assignment to team members despite cards containing only `id`, `title`, and `details`. The frontend README starts only Next.js, although API rewrites require a backend. The database guide says removing `UNIQUE user_id` is sufficient for multiple boards, but current reads select one arbitrary row and writes update every board belonging to the user. It also attributes fixed-column comparison to Pydantic, although that check is in the API routes.

**Action:** add credentials and the backend startup command, remove the ownership claim, state that multiple-board support also needs explicit board identifiers and route/query changes, and attribute fixed-column checks accurately. Keep both READMEs short.

**Acceptance:** follow the documented steps from a clean checkout and successfully sign in; compare every advertised capability and database rule with the implementation.

## Recommended execution order

All actions remain unchecked because this task requested a review report, not implementation.

| Order | Open action | Main area |
| --- | --- | --- |
| 1 | [ ] CR-02: bind start scripts to localhost. | Deployment |
| 2 | [ ] CR-01: prevent edits during the complete AI cycle. | Board/chat |
| 3 | [ ] CR-03 and CR-04: make successful persistence a prerequisite for chat and logout. | Save lifecycle |
| 4 | [ ] CR-05: isolate E2E data before adding more browser regressions. | Test infrastructure |
| 5 | [ ] CR-06: update frontend dependencies and assess remaining advisories. | Dependencies |
| 6 | [ ] CR-07 and CR-08: handle auth failures and enforce id separation. | Frontend/backend |
| 7 | [ ] CR-09 and CR-10: restore keyboard movement and enforce reply policy. | Accessibility/AI |
| 8 | [ ] CR-11 through CR-13: correct prompt, configuration errors, and documentation. | AI/docs |

Use focused regression tests for the demonstrated failures, then run the existing unit/lint/build and isolated container E2E checks. No database redesign, new product feature, or broad framework abstraction is required for these actions.

## What is working well

- The frontend/API/database shapes align; whole-board JSON storage is appropriate for the stated MVP and preserves card/column ordering.
- SQL uses parameters, passwords use salted scrypt and constant-time comparison, and board/chat routes enforce authentication.
- Foreign keys, uniqueness, cascading deletion, and valid-JSON constraints match the documented DDL/schema. Isolated schema probes confirmed round trips and multiple users with the same seed card ids.
- Board validators reject orphaned, repeated, and mismatched card ids; AI conversion rejects duplicate ids. Invalid AI structures and supported provider errors leave saved data unchanged.
- Saves are serialized, preventing ordinary out-of-order PUT completion within a mounted board. The remaining issues concern failure/lifecycle coordination.
- React renders card/chat content as text rather than injecting HTML. No application HTML-injection path was found in the reviewed components.
- Docker uses locked dependency installation, excludes the root `.env`, separates frontend build tools from the runtime, and mounts a persistent database volume in the start scripts. Shell line endings and executable Git modes support the cross-platform intent.
- Existing tests cover normal sign-in, CRUD, persistence after reload, pointer movement, and mocked AI updates. The gaps are concentrated in concurrent requests, rejected requests, lifecycle transitions, and keyboard access.

## Accepted limitations and remaining uncertainty

- Hardcoded MVP credentials, one board per user, temporary frontend chat history, and whole-board last-write-wins behavior across multiple tabs are explicit scope decisions. They are not treated as requests for account management or collaborative editing. CR-01 still matters because it loses saved edits within a single normal session.
- Structural validation cannot prove that an AI changed only the cards the user intended. The full-board protocol remains a semantic reliability limitation even after the identified races are fixed.
- The documented Google Fonts build-time network dependency was reproduced. Bundling local fonts is optional if offline/restricted-network builds become a requirement.
- The default session secret is suitable only for the stated local demo boundary. If access expands beyond that boundary, revisit secret provisioning, transport security, and authentication together.
- The Docker ignore file excludes the exact root `.env`, not every possible environment-file variant. Broaden exclusions when introducing such files; no existing secret inclusion was found in this review.
- Live OpenRouter accuracy, current provider routing quality, native Mac execution, mobile/touch behavior, and Docker base-image OS advisories were not validated. No claim is made that those untested areas are defect-free.
- Dependency-install layers were reused during the Docker build, so a completely uncached install was not exercised. Application compilation, Linux runtime, database initialization, persistence, and browser behavior were exercised.

# Claude Comments

I checked each finding against the code at `d95174f`. I agree with 12 of the 13 findings and partly agree with CR-07 and CR-10. My only objections are about how big the fixes should be. AGENTS.md coding standard 2 asks for the simplest fix, so several actions below are smaller than the review proposes.

**CR-01 (P1): Agree.**
- The sequence is real: `handleChat` only waits for earlier saves, and `/api/chat` saves the AI board without checking for newer edits. It is already logged in `docs/FUTUREWORK.md`.
- I agree with the review's MVP fix. `KanbanBoard` keeps an `aiBusy` flag from the start of `handleChat` until it finishes. While it is set, drag, rename, add, edit and delete are disabled.
- I would skip the backend revision check for now. With one user and one tab, the frontend lock covers the real case.

**CR-02 (P1): Agree.**
- `-p "$PORT:8000"` binds to every interface.
- The fix is one line per script: `-p "127.0.0.1:$PORT:8000"`. It matches the "runs locally" requirement and costs nothing.

**CR-03 (P2): Agree.**
- `persist()` catches the failure through `handleFailure`, so `saveQueue` resolves and `handleChat` treats a failed save as done.
- Simplest fix: keep a "save failed" flag. While it is set, `handleChat` refuses to send and tells the user to reload. A retry mechanism is not needed for the MVP.

**CR-04 (P2): Agree, but closer to P3 in practice.**
- The window is short: a few milliseconds per local PUT.
- The fix is small: the logout button awaits `saveQueue.current` before calling `onLogout`. Combined with the CR-01 lock, which also blocks logout while the AI works, that covers it.

**CR-05 (P2): Agree.**
- The default E2E run starts the backend without `DB_PATH`, so it uses `backend/data/app.db`. `reuseExistingServer: true` can also attach to a server that is already running.
- Fix: start the backend with `DB_PATH` pointing to a throwaway file, and set `reuseExistingServer: false` for the backend.
- For `E2E_BASE_URL`, a sentence in the docs that it resets the target's board is enough. An opt-in flag would be over-engineering.

**CR-06 (P2): Agree.**
- `next`, `react` and `eslint-config-next` are pinned to older exact versions, which conflicts with coding standard 1.
- I have not checked the review's version numbers (Next 16.4.0, React 19.3.0, Vitest 5.0.3). The update should begin with `npm outdated`.
- I agree with its exposure assessment: the production image serves static files only, so most advisories affect development tools, not the running app.
- I agree not to use `npm audit fix --force`.

**CR-07 (P2): Partly agree.**
- Correct: `getMe().then(setUsername)` has no catch, so a failed `/api/me` leaves a blank page. A rejected login shows no error. `handleLogout` signs out in the UI even when `/api/logout` failed.
- Fix:
  - Catch the rejections.
  - Show a short "Could not reach the server" message.
  - Only treat 401 from `/api/me` as signed out.
  - Clear the username only after logout succeeds.
- I disagree with adding a separate retry path. A reload is enough for a local MVP.

**CR-08 (P2): Agree, but I would rate it P3.**
- `BoardData` does not stop a card id matching a column id, and `findColumnId` checks column ids first.
- The UI cannot cause it, because `createId` makes `card-...` ids. Only a hand-written PUT or the AI could.
- The fix is one check in the existing validator (card ids must not overlap column ids). It covers PUT and AI responses, so it is worth adding.

**CR-09 (P2): Agree.**
- Passing only `PointerSensor` to `useSensors` drops keyboard support.
- Adding `useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })` is a few lines and is the standard dnd-kit setup.
- A keyboard E2E test should cover moving a card within a column and across columns.

**CR-10 (P2): Partly agree. I would rate it P3.**
- Correct: the prompt is the only guard, and `reply` is returned unchanged.
- The rule's purpose was to stop emojis reaching code, docs and AI answers by accident. A server-side strip enforces it cheaply.
- Fix: in `/api/chat`, remove the emoji character range from `result.reply`. Use the same pattern as `test_no_emojis.py`, kept in one place.
- Do not touch card text in the returned board. It may hold emojis the user typed, which the UI allows.

**CR-11 (P3): Agree.**
- I wrote that line to stop the model from returning empty boards from the CoreWeave provider. It does contradict deleting the last card.
- Replace "never return an empty cards list" with "never drop cards the user did not ask to delete".

**CR-12 (P3): Agree, and there is a further risk.**
- `os.environ["OPENROUTER_API_KEY"]` raises `KeyError`, which `/api/chat` does not catch, so it returns 500.
- Do not switch to `os.environ.get(...)`. With `api_key=None`, the OpenAI client falls back to `OPENAI_API_KEY`, which is in our `.env`. That would send the OpenAI key to OpenRouter.
- Fix: in `get_client`, raise a `ValueError("OPENROUTER_API_KEY is not set")` when the key is missing. The route already handles `ValueError`: it logs it and returns the friendly reply, and the board is not changed.
- A startup failure would block the non-AI parts of the app for no reason.

**CR-13 (P3): Agree.**
- `README.md` has no `user` / `password` credentials. The "Delegate responsibility" bullet promises card owners, which do not exist. You wrote the feature list, so whether to remove or reword that bullet is your call.
- `frontend/README.md` should say the dev server needs the backend. The command is in CLAUDE.md.
- `docs/DATABASE.md` is wrong in two places:
  - Dropping `UNIQUE user_id` is not enough. `get_board` and `save_board` select by `user_id` only, so boards also need ids in the queries and routes.
  - The fixed-column check is `same_columns` in `main.py`, not a Pydantic validator.

**Execution order:** I agree with the review's order.
- CR-02, CR-11, CR-12 and the CR-13 docs are a few lines each and could go in one small commit first.
- CR-01, CR-03 and CR-04 all change the board's save and AI lifecycle in `KanbanBoard.tsx`, so they should be done together.
