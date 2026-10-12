# Project Plan V2

Remediation plan prepared on 11 October 2026 against commit `d95174f3e526384322e948f1102098c211640bfe`.

This document is the implementation checklist for Codex and Claude. It translates [Implementation_Strategy.md](Implementation_Strategy.md) into project parts and addresses all 13 findings in [Code_Review.md](Code_Review.md). [PLAN.md](PLAN.md) records the original MVP design and completed work; its checked items do not establish completion of this plan.

Each part lists its goal, files, implementation checklist, tests and success criteria. All remediation starts unchecked. Check off an item only after implementing and verifying it. Record actual commands, results and remaining limitations under that part; leave unavailable required checks unchecked with a reason.

## Execution instructions

- Read root and applicable directory `AGENTS.md` files before editing. Inspect the working tree and preserve existing user changes.
- Work in the listed order. Finish Part 1 before running any E2E tests. Keep Part 2's lifecycle changes together and Part 3's dependency update separate so failures have an identifiable cause.
- Confirm each defect through the relevant source path or a focused regression before fixing it. Identify the root cause of failures before changing code; do not guess.
- Use the smallest change that meets the stated behavior. Reuse existing components, save serialization, validation and error handling.
- Coordinate file ownership if Codex, Claude or subagents work concurrently. One agent should own the shared board/auth lifecycle changes.
- Use deferred promises or intercepted requests for asynchronous regressions. Avoid timing sleeps and tests that only mirror implementation details.
- Run focused checks during each part, then the integrated checks in Part 6. Historical review results are context, not new validation evidence.
- Ordinary tests use mocks and disposable data. From `backend/`, run `uv run pytest -k "not test_live_"` without loading `.env`. Every new provider test must retain the `test_live_` prefix; optional live checks are selected separately.

## Key decisions

- **Architecture:** retain static Next.js export served at `/` by FastAPI, Python dependencies managed with uv, and the single multi-stage Docker image. Keep development API rewrites.
- **Database and product scope:** retain SQLite whole-board `BoardData` JSON, one board per user and the seeded `user` / `password` login. Column ids and order remain fixed; titles can be renamed. No schema migration or new account/multi-board feature is required.
- **Persistence:** saves remain serialized. The latest visible board is saved only when that snapshot has been acknowledged by the backend; a settled promise queue alone is insufficient.
- **Chat/logout:** one board-owned operation lock protects the complete persistence checkpoint and dependent request. All mutation/save entry points obey it. Failed saves retain local changes and offer one manual retry.
- **AI:** retain OpenRouter, `openai/gpt-oss-120b`, Structured Outputs, `AIBoard` conversion and the current provider exclusion. A returned AI board is already persisted by the backend.
- **Testing:** own the E2E servers and temporary database. Container checks use a separate image/container/test volume, preserving the developer's `pm-app`, `pm-data` and development databases.
- **Libraries and UI:** verify current stable library releases when implementing. Preserve the approved colors and existing UI structure. Dependency versions quoted in the review are not upgrade pins.

## Notes and risks

- The frontend lock protects one user in one tab. Concurrent tabs and direct API clients can still overwrite whole boards; backend revisions and AI operations remain future scope.
- Structural validation cannot prove that the AI changed only the requested content. Preserve instructions to leave unrelated content unchanged.
- `next/font/google` needs network access during the frontend build. Keep this documented requirement; diagnose a font-download failure as an environment issue before changing application code.
- The start scripts replace `pm-app`; do not invoke them against the developer's running application during verification. Use disposable test resources.
- An external E2E target opt-in acknowledges a destructive board reset. It does not establish that the instance is disposable; select a disposable target deliberately.
- Optional live AI results and native platform checks must be recorded separately. A skipped check is not evidence that the behavior works.

---

## Part 1: Local deployment and isolated E2E tests

**Goal:** restrict the app's published port to localhost and prevent browser tests from replacing real project data.

**Findings:** CR-02 (P1), CR-05 (P2).

**Files:** `scripts/start.sh`, `scripts/start.ps1`, `frontend/playwright.config.ts`, minimal E2E setup/cleanup if needed, `frontend/tests/helpers.ts` if the guard belongs there, and E2E guidance in `frontend/AGENTS.md`.

- [x] Change the shell publish argument to `127.0.0.1:${PORT}:8000` and the PowerShell argument to `127.0.0.1:${port}:8000`. Retain default/custom ports and the persistent production volume. Keep uvicorn listening on `0.0.0.0` inside the container.
- [x] Allocate one fresh temporary directory per E2E invocation. Pass an absolute `DB_PATH` inside it to the backend server; retain `workers: 1` because the tests share one board within that run.
- [x] Set `reuseExistingServer: false` for both backend and frontend. An occupied port must fail visibly rather than attach to an unrelated service.
- [x] Stop owned servers before deleting the temporary directory, including on Windows. Clean up resources after successful and failed runs.
- [x] When `E2E_BASE_URL` is supplied, require `E2E_ALLOW_BOARD_RESET=1` before any test request or reset. Reject configuration without the flag. Retain external URL support for a deliberately selected disposable container.
- [x] Document the disposable-target requirement, reset opt-in and ordinary isolated test workflow.

**Tests:**

- [x] Both PowerShell scripts parse; both shell scripts pass shell syntax checks where a shell is available.
- [x] A separately named test container publishes to `127.0.0.1`, supports localhost browser/API access and honors a custom host port.
- [x] Ordinary E2E runs against its own temporary database and starts both owned servers.
- [x] An independent development-fixture database containing a sentinel board is unchanged after E2E. Do not create the sentinel by modifying the user's real board.
- [x] Occupied backend and frontend ports each cause a clear startup failure.
- [x] An external URL without reset opt-in is rejected before any request; an opted-in disposable instance permits the suite.
- [x] Temporary database cleanup occurs after owned servers stop, including the failed-run path.

**Success criteria:** local deployment uses a loopback binding, and ordinary browser tests cannot attach to existing services or overwrite a development board. The external reset requires deliberate opt-in. Real application resources remain untouched.

**Result:** passed. Loopback bindings were inspected on the normal and disposable containers; occupied-port regressions rejected server reuse; the independent development database remained unchanged; external targets required exact reset consent; and browser tests used only the separate test volume. The user confirmed removal of the disposable resources after validation.

- [x] Tests completed successfully; record results and platform limitations below.

### Execution evidence (11 October 2026, complete)

- Implemented the loopback publish arguments, the Node E2E wrapper and its npm entry point, early configuration guards, explicit server working directories and database overrides, and updated frontend/script guidance. The backend test command uses `uv run --no-env-file` and empty provider-key overrides.
- `npm run test:e2e:infra`: 8 passed on Windows with Node 26.3.0. Disposable subprocess fixtures verify fresh absolute paths with spaces, literal argument forwarding, inherited database preservation, failure exit codes, cleanup after child teardown and exact external consent. The added real-CLI regression verifies direct configuration rejection for missing/relative database paths and absent/incorrect external consent, without starting servers.
- `npm run lint`: passed. `npm run test:unit`: 23 passed. From `backend/`, `uv run --no-env-file pytest -q -p no:cacheprovider -k "not test_live_" --basetemp F:\AIProjects\vibe\pm\.cache\part1-pytest`: 45 passed, 4 live tests deselected; includes the no-emoji check. `UV_CACHE_DIR` points at the repository's ignored cache.
- A counting HTTP fixture received zero requests in six rejected external-target invocations: wrapper and direct Playwright CLI, each without consent or with `0`/`true`. The occupied-backend-port fixture also caused a visible startup failure and retained its service while the owned directory was removed. Additional real-server evidence follows below.
- Docker container checks were initially unavailable. The Docker Desktop/WSL logs repeated `CreateVm/HCS/0x800705aa` while bootstrapping `docker-desktop` and mounting its data disk, before the application container started. A targeted Docker Desktop restart did not recover the engine; the failed startup was stopped. Memory snapshots did not establish the underlying resource shortage, so no host memory/pagefile settings were changed. The subsequent user-operated runtime check is recorded below.
- Both PowerShell scripts passed AST parsing; both shell scripts passed Git for Windows `sh -n`. Harmless Docker stubs executing both start scripts verified default `127.0.0.1:8080:8000` and custom `127.0.0.1:18086:8000` arguments, with the existing production volume and other arguments retained. Native Mac/Linux execution remains unverified.
- Real Windows checks in `.cache/verify-part1-real.mjs` passed: 12 ordinary Chromium tests, a separate filtered card-add run, an intentionally failing browser assertion, and backend/frontend startup failures. Each run used a distinct path under `.cache/part1-real-DKty5K/temporary runs with spaces/`; the created database was observed during started-server runs, both owned ports were released and the directory was removed after CLI completion. The independent SQLite sentinel database's SHA-256 remained identical after every run. Logs and `report.json` remain in that ignored evidence directory.
- Both occupied-port regressions passed with natural teardown and preserved fixture services; six external-consent regressions received zero target requests. Evidence: `.cache/part1-verification/evidence.json`. The first sandbox run denied `taskkill` access to its own server tree; the verified tree was cleaned up, then all real-server checks ran with the required Windows process permissions. No application workaround was added for that sandbox restriction.
- `npm run build` passed. An opted-in disposable FastAPI instance serving the fresh static export at `127.0.0.1:18084` passed all 12 Chromium tests through `npm run test:e2e`. External mode allocated no local E2E database and left its target running; its creator then removed the owned server/database. Chat requests were mocked. Evidence: `.cache/part1-verification/static-external-evidence.json`. This verifies external mode, but does not replace the required Docker port-binding check.
- Windows terminal interruption remains unverified: interrupting an npm invocation through the tool's PowerShell pseudoterminal released both server ports but retained its run directory. A subsequent direct-wrapper fixture reached its deliberate timeout, removed its directory and released ports; it did not establish Ctrl+C behavior. Do not treat those observations as a passing orderly-interruption check. The retained owned path was `.cache/part1-interrupt/pm-e2e-gPAmxu`; it was subsequently removed after verifying server shutdown. Forced console/process termination cannot guarantee asynchronous cleanup. Frontend guidance records this limitation.
- The empty `E2E_BASE_URL` case was normalized to ordinary mode consistently. A real-CLI configuration-listing check confirmed the loopback base URL, one worker and all 12 tests; missing/relative direct database paths were rejected. Infrastructure tests and lint passed again after this correction; the documentation no-emoji check also passed.

### Docker recurrence audit (11 October 2026)

Times below are local Europe/Budapest (UTC+02:00), taken from Docker host logs. The user reported recovery before the second attempt.

| Time | Verified event |
| --- | --- |
| 13:53:35 | Original WSL `CreateVm/HCS/0x800705aa` startup failure, before any application/container test run. |
| Around 14:00 | Targeted Docker Desktop recovery restart reproduced the startup failure. Its failed attempt was subsequently stopped. |
| 14:19:43 | Docker's WSL bootstrap successfully started after the user's recovery; read-only resource checks confirmed engine 29.8.2, no `pm-app` container, unchanged `pm-data` creation time and unchanged `pm-app` image id. |
| 14:25:48 | Docker's own idle handler logged `stopping VM`, then `VM stopped` and `idle: shutdown`. |
| 16:32:55.185 | Docker logged `idle -> busy` for a `moby-client ... /grpc` request and began starting its VM. This aligns with the attempted `docker build -t pm-app-part1-e2e-20261011 .`. |
| 16:32:55.528–.610 | Data-disk attachment and WSL bootstrap failed at `CreateVm/HCS/0x800705aa`, before the build could execute inside the VM. |

The build request likely triggered the failing idle wake-up; this is not evidence that application code or a running frontend build exhausted Docker's resources. The exact resource rejected by HCS remains unknown. Later readings showed roughly 38 GiB available physical memory and 32 GiB free virtual memory, which cannot prove conditions at the failed allocation. No task-owned Docker/build/E2E process was active during the audit. Further Docker builds/restarts are withheld while this recurrence is investigated. The production start/stop scripts were not executed against real Docker resources.

Following the user's subsequent recovery and request for greater care, Docker start/stop and other lifecycle operations are manual for this session. The remaining runtime check uses [Part1_Docker_Verification.md](Part1_Docker_Verification.md): the user starts a disposable container from a separate tag of the existing `pm-app` image, on loopback port 18084 with a fresh test volume. The agent waits for confirmed readiness before inspection/browser tests, then asks the user to stop and remove only those test resources. No fresh Docker build is required for this runtime check. The container/image names match for clarity; their names need not match for Docker to associate a container with its image.

After the user confirmed `pm-app` running on port 8080, a health GET returned `{"status":"ok"}` and read-only inspection confirmed `127.0.0.1:8080:8000`, volume `pm-data:/app/data`, and the same image id for its container and `pm-app:latest`: `sha256:727e6344c40af70e92142ca8f46532fcb279103b6bd4e90e182493b4058a901d`. This is the user's recreated normal app, and no board tests were sent to it. The proposed manual test container and volume were both absent, and port 18084 refused connections; creation/readiness remains a user-operated step.

### User-operated Docker runtime verification

The user subsequently created the disposable container and confirmed its health endpoint. Read-only inspection established:

- Container and image tag: `pm-app-part1-manual-20261011` / `pm-app-part1-manual-20261011:latest`.
- Image id: `sha256:727e6344c40af70e92142ca8f46532fcb279103b6bd4e90e182493b4058a901d`, matching the user's existing `pm-app` image through a separate tag; no additional build was performed.
- Published port: container `8000/tcp` mapped to host `127.0.0.1:18084`.
- Database mount: only `pm-data-part1-manual-20261011:/app/data`.

From `frontend/`, `E2E_BASE_URL=http://127.0.0.1:18084` and `E2E_ALLOW_BOARD_RESET=1` with `npm run test:e2e -- --reporter=line --output <evidence>/results`: **12 passed in 8.7 seconds**, exit 0. There were zero `pm-e2e-*` directories and zero local `app.db` files under the owned temporary root. Evidence is in `.cache/part1-container-a42d5e97023f4b1eb3fa1d1e21eade40/` (`suite.log`, `report.json`, results). The suite used browser-intercepted chat responses, without live provider calls.

Both the test container and normal `pm-app` remained running with their original image ids, mappings and separate volume mounts after the suite. Both health endpoints returned `{"status":"ok"}`. Only the disposable target received browser test resets. The user subsequently confirmed removal of the test container, test volume and test image tag using the supplied cleanup commands. Cleanup is recorded from that confirmation; no further Docker wake-up or lifecycle request was made by the agent. The cleanup commands retain the normal `pm-app` and `pm-data`.

Part 1 is complete against its stated success criteria. The recorded limits remain: Windows console Ctrl+C cleanup and native Mac/Linux execution are unverified, and the Docker runtime check reused the user's existing image instead of performing a fresh Docker build. These are not reported as passing checks.

---

## Part 2: Reliable saves, chat, logout and authentication

**Goal:** prevent lost edits during AI requests and logout, and make save/authentication failures visible and recoverable.

**Findings:** CR-01 (P1), CR-03 (P2), CR-04 (P2), CR-07 (P2).

**Files:** `frontend/src/components/KanbanBoard.tsx`, `KanbanColumn.tsx`, `KanbanCard.tsx`, `NewCardForm.tsx`, `ChatSidebar.tsx`, `LoginForm.tsx`, `frontend/src/app/page.tsx`, `frontend/src/lib/api.ts`, relevant unit tests and isolated browser regressions.

### Persistence state

- [x] Retain serialized whole-board saves. Track the latest visible board snapshot and the latest acknowledged snapshot, or an equivalent explicit success result.
- [x] Record failures independently of queue settlement. Clear a save error only after the complete latest visible board has been saved successfully.
- [x] Treat an earlier failed save followed by a successful later full-board save as recovered when that later snapshot contains the current changes.
- [x] Add one **Retry save** action to the existing error area. Save the latest board through the existing queue and retain local edits if it fails. Keep reload as an explicit return to stored data, explaining that unsaved edits will be lost.
- [x] Keep save, chat and authentication errors distinct so recovery from one does not hide another failure.

### Operation lock and save checkpoint

- [x] Add a board-owned pending-operation state for chat/logout, with a synchronous guard acquired before the first asynchronous wait. Reject repeated or competing operation attempts.
- [x] Pass a disabled prop through the existing column/card/new-card/chat components. Lock drag, rename, add, edit, delete, existing open forms, submissions and **Retry save**; guard callbacks and relevant drag hooks as well as controls.
- [x] Include any pending column rename in the save checkpoint before capturing the queue. Its value already changes before blur; disabling the input must not lose that rename or let a delayed blur append a save after the checkpoint.
- [x] Freeze all UI-driven persistence enrollment once the checkpoint is captured. Let captured saves finish, but permit no new save enrollment from mutation callbacks, Retry save or rename blur until the operation settles.
- [x] Preserve unsubmitted card/add form drafts without automatically submitting them.
- [x] Drain the frozen queue and check the latest persistence outcome after awaiting it. Do not use an error/state value captured before the wait as proof of success.
- [x] Show a brief status for the lock, using the existing color scheme. Release it in `finally` on every success and failure path.

### Chat and logout flows

- [x] Chat follows this order: acquire lock, include pending rename, capture/drain saves, verify latest persistence, send `/api/chat`, apply response, release lock. Send no chat request after failed persistence.
- [x] Keep mutations and logout locked for the whole save-wait/chat cycle. Friendly backend replies with `board: null` and rejected requests must both release the lock.
- [x] Apply a returned AI board to both displayed state and the saved checkpoint. Do not issue a redundant PUT because the backend already saved it.
- [x] Explicit logout follows the same lock/checkpoint flow and calls `/api/logout` only after successful persistence. Update `onLogout` to return a promise that the board can await and handle.
- [x] Keep the board mounted with a visible error if saving or explicit logout fails. Clear local auth only after a successful logout response.
- [x] Add a separate `onSessionExpired` path for confirmed 401 responses from authenticated APIs. Clear local auth directly, without entering the save-before-logout flow or issuing recursive logout requests. Do not claim expired-session edits were saved.

### Authentication requests and UI

- [x] Apply the existing `ApiError` convention to unsuccessful auth responses while retaining ordinary network errors for component handling.
- [x] `/api/me`: only 401 returns signed-out state. Show a visible session-check/loading state; network/server failures show a connection error with a reload instruction.
- [x] Login: distinguish invalid credentials (401) from network/server errors. Catch rejections, retain entered values and permit resubmission.
- [x] Logout: inspect the response status, catch errors and retain signed-in UI when explicit logout fails.

**Tests:** use deferred promises or intercepted requests; run browser tests only after Part 1.

- [x] Hold the first of two queued edits, start chat and verify no chat request starts before both saves succeed. Verify the server receives the latest board before chat.
- [x] Repeat the two-edit scenario with logout; both edits persist before the logout request and remain after signing in again.
- [x] Verify every mutation path, open form, rename blur and Retry save is blocked throughout chat/logout. Repeated chat/logout attempts send no duplicate request; blocked retries enqueue no PUT.
- [x] Fail the latest PUT and verify chat/logout sends no dependent request, local changes remain visible and a save error appears.
- [x] Retry the latest board successfully and verify chat/logout becomes available and includes all retained changes. Also verify recovery through a later successful full-board edit.
- [x] Start chat/logout with a column rename awaiting blur; the title reaches the stored board before the dependent request and no late blur save occurs.
- [x] Verify chat success, reply-only success, friendly backend failure and network failure all release locks. Applying an AI board sends no redundant PUT.
- [x] Return 401 during board loading/saving/chat and verify session expiry does not recurse into logout or wait on the failed queue.
- [x] Reject `/api/me`, `/api/login` and `/api/logout` fetches, and return 500 for each. Require visible errors, no unhandled rejection and accurate auth state.
- [x] Preserve existing login/logout, CRUD and persistence-after-reload coverage. Run frontend unit tests and lint.

**Success criteria:** queued edits persist before chat/logout; failed saves prevent dependent operations and recover through Retry save; board mutations remain locked through the complete operation; authentication errors leave an accurate, actionable UI. No normal single-tab AI/save/logout sequence discards acknowledged edits.

- [x] Tests completed successfully; record deferred-request and failure-path results below.


### Implementation and verification record - 11 October 2026

Status: Part 2 complete. Application changes, local verification and fresh static Docker integration passed; the user confirmed manual test-resource cleanup.

The baseline regressions failed as expected: a failed save still permitted chat, and HTTP 500 from session checking/login/logout resolved as null, false and success. The source confirmed that a swallowed save rejection was mistaken for acknowledgment, controls remained mutable during chat, and logout bypassed persistence/status validation.

Implemented immutable latest/acknowledged/enqueued snapshots, serialized saves, guarded manual retry, and a synchronous operation lock across the save checkpoint and dependent request. Pending renames join the checkpoint once. Disabled controls, guarded callbacks and invalidated drags prevent later enrollment. Drafts remain in their forms; open card editors refuse chat until saved/canceled. Returned AI boards are acknowledged without PUT. Explicit logout waits for persistence and its successful response; protected 401 expires directly. Per-effect/request lifetime markers ignore obsolete responses and unstarted jobs, including Strict Mode cleanup. Session checking and login now display accurate pending/error states and permit recovery.

| Verification | Result |
| --- | --- |
| Frontend `npm run test:unit` | 73 passed across seven files, including 28 controlled board lifecycle cases. |
| `npm run lint` and `npx tsc --noEmit` | Passed. Test globals/matcher declarations were added to the existing setup after type checking demonstrated their absence. |
| `npm run build` | Passed; current source exported to static frontend files. |
| Ordinary `npm run test:e2e` | 30 passed in Chromium against owned development servers and a fresh disposable database; 18 browser regressions added to the original 12. |
| `npm run test:e2e:infra` | Eight passed, preserving Part 1 isolation/consent checks. |
| Backend `uv run --no-env-file pytest -q -p no:cacheprovider -k 'not test_live_'` with workspace cache/basetemp | 45 passed, four live-provider tests deselected; includes the repository character-policy check. |
| Fresh static Docker image and external E2E | User built/started the isolated image; all 30 Chromium tests passed against its static frontend served by FastAPI in 19.6 seconds. |
| Disposable Docker resource cleanup | User confirmed removal of the test container, volume and image using the supplied commands. |

Deferred tests prove `PUT 1 -> PUT 2 -> chat/logout`, with two distinct column edits present in the stored board before the dependent request. Controls remain locked in both phases, and same-tick competing events cannot mutate/enroll before React renders disabled state. Failed latest saves block both operations; failed/manual retries retain edits; later full-board success recovers earlier failure, while older success cannot acknowledge a newer snapshot. Save recovery leaves unrelated chat/auth errors intact.

Browser gates release successful saves to the real disposable backend and inspect its board. Reload or re-login retains both edits. Mocked AI fixtures persist their board before replying; only browser PUTs count toward the no-redundant-save assertion. Tests cover focused rename/late blur, add/editor drafts, active pointer release after unlock, network/server auth failures, friendly/rejected chat and direct expiry on load/save/chat. Unit tests also cover late save/chat success or 401 after remount and obsolete Strict Mode load/session responses.

No Docker lifecycle command or real AI request was issued by the agent. Manual fresh-build/start/test/cleanup instructions are in [Part2_Docker_Verification.md](Part2_Docker_Verification.md). Existing real `pm-app`/`pm-data` resources were not test targets. Already accepted server writes and concurrent tabs remain outside the frontend lifetime/lock guarantee.

Docker verification used image `sha256:59b55e20acaacc6736efb0773ca7e67871720976cc71b596958d02cb6900debb`, created at `2026-10-11T16:39:50.776417212Z`, matching the running container and `pm-app-part2-manual-20261011:latest` tag. Read-only inspection confirmed `127.0.0.1:18084 -> 8000/tcp` and only `pm-data-part2-manual-20261011` mounted at `/app/data`; health returned `status: ok`. External mode started no development servers and allocated no local E2E database. All chat calls were intercepted. No real app container or data volume was used by the suite.

- [x] Fresh disposable static container passes the complete browser suite.
- [x] User confirms removal of the Part 2 test container, volume and image.

Cleanup is recorded from the user's confirmation. The agent issued no further Docker command after confirmation, avoiding an unnecessary engine wake-up. Part 2 is complete against its stated success criteria. The normal application still needs a separate manual deployment to receive these changes; testing used only the disposable instance.

---

## Part 3: Current frontend dependencies

**Goal:** update frontend dependencies against current stable releases and security fixes while preserving the static frontend architecture.

**Finding:** CR-06 (P2).

**Files:** `frontend/package.json`, `frontend/package-lock.json` and configuration only where a verified migration requires it.

- [x] Run `npm outdated`, inspect registry metadata and run `npm audit`. Record the date, current versions and relevant advisories; verify official migration, peer dependency and Node requirements.
- [x] Select current stable releases at execution time. Do not copy historical version suggestions from the review as upgrade pins.
- [x] Update Next.js, React with React DOM, and Vitest with matching coverage plus compatible Vite/plugin dependencies. Review all direct dependencies. Following the user's security/current-software priority, replace the incompatible Next ESLint configuration with maintained native Oxlint framework rules rather than pinning end-of-life ESLint or older TypeScript. Record rule mappings and exceptions.
- [x] Regenerate the lockfile through npm. Avoid forced audit fixes and manual lockfile edits.
- [x] Retain static export, development rewrites and the FastAPI boundary; adjust only configuration required by the selected releases.
- [x] Assess remaining advisory dependency paths and applicability to development/build tools versus the Python/static runtime. Record any remaining advisory's evidence and remediation status below.

**Tests:**

- [x] Clean `npm ci` succeeds with the updated lockfile, including the Node 24 Docker frontend stage.
- [x] `npm run test:unit`, `npm run lint` and `npm run build` pass from `frontend/`.
- [x] Isolated container E2E passes with the updated static export and mocked chat.
- [x] Rerun the audit; every remaining advisory has an evidence-backed disposition rather than unexplained suppression.

**Success criteria:** the frontend uses verified current stable dependencies with reproducible locked installation, and all application checks pass. Remaining advisories have documented applicability and resolution status.

- [x] Tests completed successfully; record versions, audit results and migration changes below.

### Execution evidence (12 October 2026, Part 3 complete)

Status: Part 3 complete. Local checks, strict Node 24 Docker installation/build and all 30 static-container browser tests passed. The user confirmed removal of the disposable test container, volume and image. The chronological evidence below retains the earlier Docker recovery milestones.

See [Part3_Dependency_Update.md](Part3_Dependency_Update.md) for all selected versions, engines/peers, official sources, lint-rule mappings, audit disposition and installation hashes. All 23 retained/new direct packages match their verified current stable registry releases. Next.js is 16.4.0, React/DOM 19.3.0, TypeScript 7.0.2, Vitest/coverage 5.0.3 and transitive Vite 8.3.4. Oxlint 1.87.0 and oxlint-tsgolint 7.0.2004 replace ESLint and eslint-config-next; no peer bypass or old-version pin was accepted.

- Clean local `npm ci --strict-peer-deps --engine-strict`: passed on Node 26.3.0/npm 12.0.2, manifest/lock SHA-256 unchanged. `npm ls --all --json`: exit 0. `npm outdated --json`: empty, exit 0.
- `npm run test:unit`: 73 passed across seven files. Matching V8 coverage also passed after the final configuration/type migrations: 91.98% statements, 86.03% branches, 93.75% functions and 94.37% lines. The report includes unexecuted application files; this is measured coverage, not a new threshold.
- `npm run lint` and `npm run typecheck`: passed. Nine migration smoke fixtures confirmed eight representative invalid patterns are rejected and a valid component is accepted. All existing lifecycle assertions are retained.
- `npm run test:e2e:infra`: eight passed. Ordinary development E2E: all 30 Chromium tests passed in 42.8 seconds with mocked chat, owned servers and `F:\AIProjects\vibe\pm\.cache\part3\e2e-temp\pm-e2e-eXjOrK\app.db`; the run directory was removed afterward.
- `npm run build`: passed with Next.js 16.4.0 and TypeScript checking enabled; `frontend/out/index.html` exists. The phase-specific static export and development API rewrites are unchanged. Next dev automatically added its managed guidance block to frontend/AGENTS.md; the installed static-export and TypeScript guides were reviewed.
- Final full `npm audit --json`: zero reported vulnerabilities, exit 0, versus 27 affected package entries before the update. The initially unresolved braces lint chain was removed with the lint-toolchain migration; no audit exclusion, forced downgrade or suppression was used.
- Repository character-policy test and `git diff --check`: passed after writing the execution documentation.
- Docker's frontend stage now prints Node/npm versions and uses strict peer/engine checks. `.dockerignore` excludes generated caches and coverage. Node 24 must be at least 24.15.0 for current jsdom; the manual build refreshes the base image with `--pull`.

The Node 24 Docker installation/build and external static-container E2E remain unchecked until the user builds/starts the disposable instance using [Part3_Docker_Verification.md](Part3_Docker_Verification.md). No Docker command or lifecycle operation was issued by the agent during this implementation. Part 3 is not yet marked complete.

The user's first build attempt stalled while the selected docker-container builder was pulling `moby/buildkit:buildx-stable-1`, before application build steps. Builder inventory is requested to identify an existing integrated Linux builder. The reason for the pull stall remains unknown; this is not recorded as a frontend failure or Docker crash. See the manual verification document for the diagnostic record.

Subsequent evidence resolved the immediate stall: both listed builders were inactive docker-container instances, the direct pull also waited, and saved host logs showed WSL failing to attach Docker's data disk/start its VM at 10:54:45 Budapest time on 12 October with `Wsl/Service/AttachDisk/CreateVm/HCS/0x800705aa` (insufficient system resources). At 11:38 the internal init API was still unresponsive after over 43 minutes. No application build step had started. The exact resource-allocation cause remains unknown. Further build/pull retries are withheld pending user-operated Desktop recovery and a responsive `docker version` Server result. The agent inspected saved logs only and made no Docker/WSL lifecycle or host-setting change.

The user subsequently supplied a responsive Linux Server result after manual recovery: Docker Desktop 4.94.0, engine/client 29.8.2, API 1.56, containerd 2.3.6 and runc 1.5.1, context desktop-linux. A single manual build retry is now appropriate; the command explicitly includes `--load` for the docker-container builder's local image output. Node 24 build and container E2E checks remain pending. The underlying intermittent WSL allocation issue is not marked resolved.

The user later confirmed that rebooting resolved the stall for this attempt and supplied Desktop build record `mnix06ljs656jg638iicdlkf7` for the requested test-image build. The build-details link has not been inspected here; saved logs and the loaded image ID are requested through the manual verification guide. Docker installation/build, container E2E and completion remain unchecked until their evidence passes. Reboot recovery does not establish cached RAM as the root cause. The agent issued no Docker command.

The subsequently supplied log.txt verifies the fresh Docker build for that record: Node 24.21.0/npm 11.19.0 ran `npm ci --strict-peer-deps --engine-strict` successfully (159 installed packages, 160 audited, zero reported vulnerabilities). Next.js 16.4.0 compiled, checked TypeScript and generated all four static pages; the export was copied into the FastAPI image. The final image was named and unpacked as `pm-app-part3-manual-20261012:latest`. The user's image inspection returned `sha256:3ce44f9fde9027c295a8f2c1d7c9d52119fceea8110f8b617870d0d9b04368e9`, created at 12:05:52 Budapest time on 12 October (10:05:52 UTC). The Docker installation/build checkbox is now checked. Manifest/lock hashes still match the locally verified values. Disposable container startup, mocked external E2E and cleanup remain pending; Part 3 is not complete. No Docker command was issued by the agent.

After the user started the disposable container and confirmed health `status: ok`, read-only inspection verified container `5a722f5eec2cf6eb86074c454b8585c8b6a713d133d5d58173ad8da5cf42517d` running the exact build image, `127.0.0.1:18084 -> 8000/tcp`, and only the distinct `pm-data-part3-manual-20261012` volume mounted at `/app/data`. The container and volume were created at 12:24 Budapest time; both provider-key overrides were empty. Inspection required Docker pipe access outside the tool sandbox; no lifecycle change was made.

`npm run test:e2e -- --reporter=line,json --output=F:\AIProjects\vibe\pm\.cache\part3\docker-e2e\artifacts` passed all 30 Chromium tests in 18.7 seconds on 12 October at 12:25 Budapest time, using external URL `http://127.0.0.1:18084` with exact reset opt-in. There were no failures, skips or flaky tests. All chat calls were mocked. External mode started no development servers and created no local E2E database; the normal `pm-app` and `pm-data` were not test targets. Evidence: `.cache/part3/docker-e2e/results.json`, `inspection.json` and the saved build log in `.cache/part3/`.

All Part 3 checks and success criteria have passed. After testing, the test container was left running for user-operated cleanup, as recorded below.

- [x] User confirms removal of the Part 3 test container, volume and image.

The user supplied successful stop/remove output for `pm-app-part3-manual-20261012`, removal of `pm-data-part3-manual-20261012`, and image untag/deletion of `sha256:3ce44f9fde9027c295a8f2c1d7c9d52119fceea8110f8b617870d0d9b04368e9`. Cleanup is recorded from that confirmation; no further Docker request was issued by the agent. Part 3 is complete. The normal application's deployment remains a separate manual step; Part 4 has not been started.

---

## Part 4: Backend validation and AI response rules

**Goal:** reject invalid board ids, enforce the assistant reply policy, permit legitimate empty boards and handle missing AI configuration safely.

**Findings:** CR-08 (P2), CR-10 (P2), CR-11 (P3), CR-12 (P3).

**Files:** `backend/app/models.py`, `backend/app/ai.py`, `backend/app/main.py`, one small shared character-policy helper if needed, `backend/tests/test_board.py`, `test_ai.py` and `test_no_emojis.py`.

- [x] Add a disjoint-id check to `BoardData.check_cards`: no card id may equal a column id. Reuse `AIBoard.to_board()`'s existing `BoardData` construction to enforce the same rule for AI responses.
- [x] Move the repository's existing prohibited-character definition into a small shared helper and use it in both the repository scan and runtime assistant reply stripping.
- [x] Sanitize only assistant replies before returning them. Preserve ordinary text, user messages, card titles and details; use escaped Unicode code points in test source.
- [x] Replace the blanket prohibition on empty `cards` with instructions to preserve cards the user did not request deleting. Explicitly allow zero cards after deleting the final card while retaining the fixed columns and empty `cardIds`.
- [x] Preserve the current provider exclusion unless new evidence establishes a reason to change it.
- [x] Check `OPENROUTER_API_KEY` for missing or empty values before constructing the SDK client; raise `ValueError("OPENROUTER_API_KEY is not set")` and pass only a verified explicit key to `OpenAI`.
- [x] Use the existing route catch/logging and friendly `board: null` response for configuration failure. Keep non-AI board/auth workflows available. Do not introduce an application-wide startup failure or a broad exception catch.

**Tests:**

- [x] A colliding PUT returns 422 and leaves the stored board unchanged; valid ids still succeed.
- [x] Colliding mocked AI output produces the existing friendly failure and does not save a board.
- [x] Mocked prohibited assistant characters do not reach the client; normal reply text and permitted user/card content remain intact.
- [x] A mocked final-card deletion persists a valid empty board with all fixed columns retained; unrelated cards remain unchanged in ordinary deletion scenarios.
- [x] Missing and empty OpenRouter keys each produce the supported failure with a dummy `OPENAI_API_KEY` present. Assert the SDK client is not constructed, no provider request occurs and the board is unchanged.
- [x] Board/auth routes still work without AI configuration. Existing malformed-board and provider-error tests remain passing.
- [x] Run `uv run pytest -k "not test_live_"` from `backend/`, including the repository no-emoji test.
- [x] Record whether an optional `test_live_` final-card scenario was run or skipped; its result does not replace mocked regression coverage.

**Success criteria:** both board input paths enforce id separation; assistant replies comply with the character policy without altering user content; deleting the final card is supported; absent AI configuration neither leaks a fallback credential nor prevents board use.

- [x] Required tests completed successfully; record optional live-test status separately below.

### Execution evidence (12 October 2026, Part 4 complete)

Status: Part 4 complete. All required local and Linux-container checks passed; the user confirmed removal of the disposable test container, volume and matching image. The optional live-provider tests were not run. The chronological record below retains the earlier readiness milestones.

Implementation started from commit `682f5508f158c8850d15feb41d769b5e03611a45` with a clean tracked working tree. The pre-existing untracked `.claude/` directory was preserved. No dependency, schema or frontend application change was needed.

Root causes were confirmed in the current code and by failing regressions before implementation. The selected new cases initially produced 11 failures and two passes: PUT/AI id collisions were accepted, prohibited reply characters survived, the final-card prompt still forbade an empty list, and missing/empty keys did not fail before SDK construction. The final-card response itself already persisted correctly; the contradiction was in the prompt. The installed OpenAI 3.28.0 source also confirmed that `api_key=None` selects `OPENAI_API_KEY`.

Implemented one card/column id intersection check in `BoardData`, the exact existing character ranges in `app/text_policy.py`, reply stripping only at the response boundary, corrected final-card instructions and the explicit OpenRouter-key guard. `AIBoard.to_board()` inherits the validator. Existing targeted catches, save ordering, model/provider routing and fixed-column checks are retained. User messages, conversation history, column titles, card titles/details and stored boards are not sanitized.

| Check | Result |
| --- | --- |
| Focused board/AI/repository-policy tests | 51 passed, five live tests deselected. |
| Full non-live backend suite | 59 passed, five live tests deselected in 7.12 seconds. |
| Isolated development Chromium suite | 30 passed in 45.4 seconds; zero failures, skips or flaky results; all chat mocked. |
| Owned browser database cleanup | `.cache/part4/e2e-temp/pm-e2e-3pwLZ8` removed after server teardown. |
| Repository policy and diff whitespace | Passed, including final execution and manual-verification documentation. |
| Optional live final-card test | Added as `test_live_delete_final_card`; not run. No provider call or real key loaded. |
| Fresh Linux static-container API checks | Six passed on Python 3.13.16; id rejection, unchanged data, empty-board persistence, missing-key failure and board/auth availability. |
| Static-container Chromium suite | 30 passed in 18.8 seconds; zero failures, skips or flaky results; all browser chat mocked. |

Backend tests ran from backend with `uv run --locked --no-env-file pytest -q -p no:cacheprovider -k "not test_live_"`, an ignored owned basetemp and XML report. Both inherited provider keys were emptied. Local Python was 3.14.6, FastAPI 0.143.0, Pydantic 2.14.0, OpenAI 3.28.0 and pytest 9.1.1. The Docker runtime remains Python 3.13; Linux verification is separate. Manifests/locks remain unchanged, so Part 3's frontend tool and dependency evidence remains applicable. Evidence: `.cache/part4/red.xml`, `focused.xml`, `backend.xml` and `development-e2e/results.json`.

Follow [Part4_Docker_Verification.md](Part4_Docker_Verification.md) for fresh test-image build, startup, inspection, API/browser verification and cleanup. No Docker command was issued by the agent during local implementation.

The user supplied image inspection for `pm-app-part4-manual-20261012:latest`: `sha256:bf7d07dfd47dcaac2ab168c3773415ca6ed24489731941b28d0589461ffe55fd`, created on 12 October at 12:17:01 UTC / 14:17:01 Budapest time. This confirms the test tag exists; the build log was not supplied. Disposable container startup and the Python 3.13 runtime/API/browser checks remain pending. The agent issued no Docker request.

- [x] Fresh disposable Docker image passes the API and complete mocked browser checks.
- [x] User confirms removal of the Part 4 test container, volume and image.

The user started container `691c37a22d4e126dc6adac29d699076f7a40213c3a1ee1e44334b00205b1689b`, supplied health `status: ok` and reported Python 3.13.16. Read-only inspection matched the exact image ID above, `127.0.0.1:18084 -> 8000/tcp`, only `pm-data-part4-manual-20261012:/app/data`, and empty OpenRouter/OpenAI key overrides. Container and volume were freshly created at 14:18:54 Budapest time on 12 October.

Six API checks passed against that verified disposable instance: signed-in board/auth workflows without AI configuration; colliding PUT 422 with unchanged stored data; valid distinct-id persistence preserving permitted user text; supported empty-key chat failure with unchanged board; empty-board persistence retaining all fixed columns; and restoration of the original disposable board followed by successful logout. Saved container logs confirmed the deliberate chat request reached `ValueError: OPENROUTER_API_KEY is not set`. Local constructor spies separately establish no SDK construction for missing/empty keys with a fallback key present.

At 14:21 Budapest time, `npm run test:e2e -- --reporter=line,json --output=F:\AIProjects\vibe\pm\.cache\part4\docker-e2e\artifacts` passed all 30 Chromium tests in 18.8 seconds with exact external reset opt-in. There were no failures, skips or flaky results. All browser chat calls were mocked; no live provider call was made. External mode created no development servers or local E2E database, and the normal app/data resources were not test targets. Evidence: `.cache/part4/docker-e2e/inspection.json`, `api-results.json`, `results.json` and `configuration-guard.log`.

All required checks and Part 4 success criteria passed. The user subsequently supplied successful output for stopping/removing `pm-app-part4-manual-20261012`, removing `pm-data-part4-manual-20261012`, and untagging/deleting the tested image `sha256:bf7d07dfd47dcaac2ab168c3773415ca6ed24489731941b28d0589461ffe55fd`. Cleanup is recorded from that confirmation; no further Docker request was issued. Part 4 is complete and Part 5 has not been started. Backend/database reference-document updates remain assigned to Part 6. The agent performed only read-only Docker inspection/log reads and API/browser verification after readiness; no Docker lifecycle action was issued. Normal application deployment remains a separate manual step.

---

## Part 5: Keyboard card movement

**Goal:** allow keyboard users to reorder and move cards, with the same persistence and operation locks as pointer users.

**Finding:** CR-09 (P2).

**Files:** `frontend/src/components/KanbanBoard.tsx`, card activation handling if needed, and `frontend/tests/kanban.spec.ts`.

- [x] Register `KeyboardSensor` alongside `PointerSensor`, initially verifying the installed `sortableKeyboardCoordinates` API; replace its getter only after the layout failure below is demonstrated.
- [x] Keep drag-cancellation cleanup so Escape clears active-card/overlay state without saving; verify the existing Part 2 cleanup rather than duplicating it.
- [x] Verify the stock helper in this board's actual layout. Add a small board-aware coordinate getter only if focused tests demonstrate a failure.
- [x] Preserve normal Space/Enter behavior in nested edit/delete controls and form inputs. Keyboard dragging must obey Part 2's lock and persistence guards.

**Tests:**

- [x] Keyboard-only within-column reorder sends the correct PUT payload and persists after reload.
- [x] Keyboard-only cross-column movement works for populated and empty destination columns and persists after reload.
- [x] Movement remains usable when horizontal scrolling is required.
- [x] Escape cancels the drag, clears the overlay, leaves the board unchanged and sends no PUT.
- [x] Nested buttons and editing inputs remain usable; pending chat/logout prevents keyboard mutation.
- [x] Existing pointer movement still passes. Run frontend unit tests and the focused isolated browser suite.

**Success criteria:** keyboard users can move and reorder cards reliably in the rendered layout, save the result and cancel without mutation. Pointer behavior and data-loss protections remain intact.

- [x] Local tests completed successfully; record layout cases and any coordinate-getter change below. Fresh static Docker verification is tracked separately.

### Implementation and verification record - 12 October 2026

Status: Part 5 complete. Implementation, local checks and fresh static Docker verification passed; the user confirmed disposable-resource cleanup. Part 6 has not started.

The initial keyboard reorder regression failed because the focused card never entered a drag: KanbanBoard registered only PointerSensor. Installed core 6.3.1/sortable 10.0.0/utilities 3.2.2 source confirmed the supported KeyboardSensor API and its activator-target check. KanbanCard now combines node/activator refs on the existing article. Nested Space/Enter actions and editing fields retain native behavior. Existing cancel and operation invalidation clear activeDrag/activeCardId without enrollment, and both sensors use the unchanged moveCard/final-drop update/save queue.

The stock sortableKeyboardCoordinates was installed and tested first: six of seven focused browser cases passed, but Right skipped empty Discovery and selected card-4 in In Progress. Captured geometry at viewport 1280 x 720, horizontal scroll 0: columns were 180 x 888, the source card 146 x 244, and the collision overlay 260 x 114. The geometric corner ranking favored the shorter card two columns away over the tall empty wrapper. A unit regression reproduces that ranking using the captured measurements.

The small keyboardCoordinates helper follows fixed column order horizontally and current card order vertically, uses measured target centers and prevents boundary wrapping. Keyboard collisions use closestCenter, omitting populated column wrappers; empty columns remain eligible. Pointer collisions retain closestCorners and the existing 6px activation distance. No intermediate board mutation/save or new drag dependency was added. Built-in focus restoration passed after cross-column remounts and Escape; no custom focus machinery was needed.

Browser tests navigate to activators through Tab, then use Space/Enter/arrows/Escape. They await target announcements and exact PUT responses, compare intended cardIds payloads and reload. The 760 x 900 viewport case traverses to initially offscreen Done and verifies horizontal scroll plus persisted membership. Nested tests cover both activation keys on Edit/Save/Delete, spaces in titles and line breaks in details. Controlled saves/dependent responses establish lock behavior in both phases of chat/logout, no extra PUT, recovery, and rejection of an old drop after unlocking. Logout failure is deliberately mocked to retain the mounted board for the recovery test; existing tests separately verify successful logout/re-login.

A subsequent-drag test initially raced dnd-kit's deferred document key listener. Temporary trace logging showed no coordinate-getter entry for the prematurely sent arrow, and installed KeyboardSensor.attach schedules listener attachment with setTimeout. The shared browser activation helper now waits for the new measured initial target before arrows. Four cancellation repetitions and the corrected complete suite passed. No fixed sleep or application workaround was introduced; temporary logging was removed.

| Verification | Result |
| --- | --- |
| Initial missing-sensor regression | Failed as expected; evidence in .cache/part5/red.json. |
| Stock helper and empty-column geometry | Six passed, one failed; reproduced with captured geometry in stock.json and geometry-red.json. |
| Frontend unit suite | 85 passed across eight files, including 11 coordinate cases and a new cancel/late-end lifecycle case. |
| Cancellation stability | Four consecutive Chromium cases passed after waiting for observable activation readiness. |
| Complete owned-development Chromium suite | 42 passed in 44.7 seconds, no failures/skips/flaky results; includes 12 new keyboard cases. |
| Oxlint, TypeScript and static export | npm run lint, npm run typecheck and npm run build passed. |
| E2E isolation infrastructure | Eight passed, preserving owned data/server and external reset opt-in behavior. |
| Repository character policy and whitespace | The backend no-emoji test passed after documentation updates; git diff --check passed. |

Evidence is retained under ignored .cache/part5/: unit.json, cancel-fixed.json and development-e2e-final.json, plus earlier failure traces/geometry. The final ordinary E2E run used a fresh wrapper-owned database, backend 8001/frontend 3000, no service reuse, empty provider overrides and mocked chat. Package manifests/locks and backend application code were not changed. Frontend guidance records the new keyboard behavior. No Docker request or live provider call was issued during implementation; normal app/data resources were not test targets.

After the final run, its reported pm-e2e-wmgyR3 directory was absent and neither owned service port was listening. Only compiler/Playwright cache directories remained under the configured test temp root. Normal success cleanup is verified; the previously recorded Windows Ctrl+C limitation is unchanged. The policy test ran with locked uv and no env-file loading; its XML result is in .cache/part5/policy.xml.

Follow [Part5_Docker_Verification.md](Part5_Docker_Verification.md) for the fresh disposable static build, manual startup, confirmed-readiness inspection/browser checks and cleanup. Part 6 still requires its final integrated image and replacement-container persistence check.

- [x] Fresh disposable static Docker image passes all 42 browser tests, including keyboard movement.
- [x] User confirms removal of the Part 5 test container, volume and image.

The user supplied the completed Part 5 build reference and image inspection: pm-app-part5-manual-20261012:latest is sha256:008b515fd2c28d8e2c47c7b1a09ad7e4de3db726cbe20d574af09eba46632649, created at 2026-10-12T12:54:20.4501328Z (14:54:20 Budapest time). Build reference: docker-desktop://dashboard/build/desktop-linux/desktop-linux/kjippgiskz2il70662zmim0qb. The full build output was not supplied; container identity, isolation, health and static-browser behavior remain to be verified after manual startup. No Docker request was issued by the agent.

The user subsequently started container 527e0f502901c3fde4b5e747f41e36d20622bcadaa1f51bf278508ac76672ebe and supplied health status: ok. Read-only inspection confirmed that container and tag use the exact image ID above, the only binding is 127.0.0.1:18084 -> 8000/tcp, only pm-data-part5-manual-20261012 is mounted at /app/data, and both provider overrides are empty. Container and volume were freshly created at 12:55:25 UTC / 14:55:25 Budapest time.

The first static browser run passed 41 tests and failed one drag-restart assertion after chat unlocked. Initial rendered target announcements alone did not eliminate the sensor's deferred-listener race. Chromium's read-only DOMDebugger.getEventListeners inspection established the observable registration state. The test activation helper now captures the existing document keydown listener count and waits for one additional listener after activation, alongside the measured target. It neither modifies the application nor adds a fixed sleep. The helper is specific to the configured Chromium suite; temporary diagnostic logging was removed. [Playwright CDP session](https://playwright.dev/docs/api/class-browsercontext#browser-context-new-cdp-session), [Chromium event-listener inspection](https://chromedevtools.github.io/devtools-protocol/tot/DOMDebugger/#method-getEventListeners)

After that test-only correction, Escape restart and chat/logout late-drop/restart cases each passed four repetitions: 12 passed in 10.6 seconds. The complete static-container suite then passed all 42 tests in 27.3 seconds, with no failures, skips or flaky results. Lint and TypeScript passed again. Application source did not change after the image build, so no image rebuild was required. Earlier local unit/build results still apply to that application source.

External tests used exact reset opt-in and only the verified disposable instance; all chat was mocked, no local development servers or E2E database were created, and normal pm-app/pm-data resources were not targeted. Evidence: .cache/part5/docker-e2e/inspection.json, health.json, results.json (initial failure), restart-verified.json and results-final.json. Required Part 5 success criteria now pass; user cleanup confirmation is the remaining completion step. Part 6's final integrated build and replacement-container persistence check remain separate. The agent performed only read-only Docker inspection and HTTP/browser verification after readiness, with no lifecycle action.

The user subsequently supplied successful output for stopping/removing pm-app-part5-manual-20261012, removing pm-data-part5-manual-20261012, and untagging/deleting the tested image sha256:008b515fd2c28d8e2c47c7b1a09ad7e4de3db726cbe20d574af09eba46632649. Cleanup is recorded from that confirmation; no further Docker request was issued. All required Part 5 checks and success criteria are complete. Part 6 remains the next unstarted section; normal application deployment is a separate manual step.

---

## Part 6: Documentation and integrated verification

**Goal:** make setup and database guidance accurate and verify the complete remediation against the original MVP requirements.

**Finding:** CR-13 (P3), plus final validation of CR-01 through CR-12.

**Files:** root `README.md`, `frontend/README.md`, `docs/DATABASE.md`, relevant `AGENTS.md` files, `docs/FUTUREWORK.md` and this plan's progress records.

- [x] Add `user` / `password` to the root README; remove the unsupported ownership/assignment claim and describe movement among fixed, renameable columns. Keep the README minimal.
- [x] Add backend and frontend startup commands with working directories to the frontend README. Use `127.0.0.1:8000` for the default development rewrite target and distinguish it from E2E's isolated backend port.
- [x] Correct `docs/DATABASE.md`: Pydantic enforces structural/disjoint-id rules; route-level `same_columns` compares fixed column ids and order.
- [x] Explain that future multiple boards also require board identifiers in queries, routes and UI selection; dropping `UNIQUE user_id` is insufficient.
- [x] Update frontend/backend/script guidance to describe the implemented lifecycle, test isolation and non-live default command.
- [x] After verification, mark the single-tab overwrite issue in `docs/FUTUREWORK.md` as addressed and retain the concurrent-client limitation.
- [x] Record implementation and validation progress in `PLAN_V2.md`. Retain `PLAN.md` as historical design and `Implementation_Strategy.md` as decision rationale.

**Tests:** run the integrated suite once focused checks pass, repeating only when subsequent changes or unresolved failures justify it.

- [x] Backend: from `backend/`, `uv run pytest -k "not test_live_"` passes, including the no-emoji scan. Do not load `.env` for ordinary regressions.
- [x] Frontend: from `frontend/`, `npm run test:unit`, `npm run lint` and `npm run build` pass.
- [x] Browser: ordinary `npm run test:e2e` passes with owned development servers and a fresh database.
- [x] Container: build a distinct test image and run isolated E2E against its FastAPI-served static frontend with external reset opt-in and mocked chat.
- [x] Persistence: verify login works and board changes survive replacement of disposable containers sharing only a test volume. Confirm loopback publishing and default/custom host-port settings.
- [x] Setup: follow the documented steps in an isolated checkout/test instance and sign in. Validate scripts on available platforms; record unavailable native platform workflows explicitly.
- [x] Dependencies: record the final audit, locked install/build result and remaining advisory dispositions.
- [x] Optional live AI: record selected create/edit/move/final-card scenarios or a clear skipped status, using temporary data and `test_live_` names. Keep provider results separate from deterministic checks.
- [x] Confirm all 13 findings map to implemented changes and acceptance evidence in Parts 1-6. A disabled button, settled queue or historical passing suite alone does not close a finding.
- [ ] Remove only test-created resources after stopping owned services; preserve real databases, `pm-app` and `pm-data`.

**Success criteria:** all required checks pass, each finding has a verified fix, documentation matches actual behavior, and the original login/Kanban/AI/local-container workflows remain working. Optional or unavailable checks have explicit status and scope.

- [ ] Remediation completed successfully; record final results and remaining limitations below.

### Execution evidence (12 October 2026, all verification passed; cleanup pending)

Updated root/frontend READMEs, DATABASE, FUTUREWORK, root/backend/frontend/scripts AGENTS and CLAUDE guidance. Credentials, supported features, fixed columns, safe test commands, database rule ownership and multi-board requirements now match source. Historical PLAN.md, Implementation_Strategy.md and Code_Review.md remain unchanged. Nine edited guides passed local Markdown-link checks.

Both production start scripts omitted `--load`; pre-change commands are captured in `.cache/part6/evidence/script-baseline.json`. With the user's reported docker-container builder, output can remain in BuildKit cache unless loaded. Added `--load` to both scripts. PowerShell parsing and Git for Windows shell syntax/stubs passed build/load, root working directory, default 8080/custom 18085, loopback mapping, persistent volume and container-only stop. Evidence: scripts.json and verify-scripts.ps1 under `.cache/part6/`. No real Docker command was executed by these checks. [Docker driver export behavior](https://docs.docker.com/build/builders/drivers/docker-container/)

The final source is copied from base commit `ed1a4e695dc96e16306d0ab59e0340d664e6a411` plus Part 6 changes into `.cache/part6/source`, with separate Git metadata. Its 93 source files exclude real .env, databases, caches and unrelated .claude files. Base identity/file hashes are in `.cache/part6/evidence/source-manifest.json`; progress documentation is synchronized separately. Package manifests/locks and application source were not changed by Part 6; its only executable changes are the two build/load flags.

| Final local check | Result and evidence under `.cache/part6/evidence/` |
| --- | --- |
| Backend locked install/non-live suite | `uv sync --locked`, then `uv run --locked --no-env-file pytest -q -p no:cacheprovider -k "not test_live_"`: 59 passed, five deselected; backend.log/backend.xml. |
| Clean frontend install | `npm ci --strict-peer-deps --engine-strict`: passed, 158 packages installed; npm-install.log. Manifest/lock agreement verified; no compatibility bypass. |
| Frontend units/coverage | 85 passed across eight files; unit.json/unit.log. V8 coverage: 91.73% statements, 86.51% branches, 90.29% functions, 94.83% lines. |
| Lint/types/static export | `npm run lint`, `npm run typecheck`, `npm run build`: passed; lint.log/typecheck.log/build.log. Google Fonts downloads succeeded. |
| Isolation infrastructure | Eight passed, including fresh DB, success/failure cleanup, exact external consent and unsafe direct-CLI rejection; infra.log. Intentional missing-CLI output belongs to a passing failure-cleanup case. |
| Ordinary browser suite | 42 passed in 45.8 seconds, no failures/flaky/skipped; development-e2e.json/log. Fresh owned DB/backend 8001/frontend 3000, no reuse, blank keys and mocked chat. |
| Documented development setup | Backend 18086/frontend 3000: sign-in, column rename with successful PUT, exact GET comparison and reload retention passed; setup.json. Missing-key chat returned friendly board:null without provider calls. Owned processes/database removed. |
| Final dated npm audit | 12 October: zero reported vulnerabilities at every severity, exit 0; npm-audit.json/npm-tree.json. No remaining reported advisory or suppression. Node 24 final-container install pending. |
| Data/local cleanup | Actual backend/data/app.db and independent Part 1 sentinel fixture hashes unchanged; preserved-data-before.json/preserved-data-after-local.json. No pm-e2e/setup directories remain; owned 3000/8001/18086 ports released. |

Runtime: Node 26.3.0/npm 12.0.2/Python 3.14.6; Next 16.4.0/React 19.3.0/TypeScript 7.0.2/Vitest 5.0.3/Playwright 1.64.0; FastAPI 0.143.0/OpenAI 3.28.0/Pydantic 2.14.0. Container target remains Node 24/Python 3.13 with locked installs.

The first backend run passed 58 checks but Git rejected the sandbox-owned copied repository when tests ran as the user. A read-only diagnostic established the ownership mismatch. A process-only safe.directory exception for this exact snapshot allowed all 59 checks to pass; no global Git configuration or application workaround was added. Initial failure evidence is retained separately.

Default development port 8000 is occupied by unrelated Manager PID 6720 on ::. A bind probe failed with EACCES and the Windows listener table established the cause; no exclusion range covered 8000. That service was preserved. The README's alternate backend/BACKEND_URL example passed on 18086; default-8000 startup remains unavailable here. The first alternate-port probe reached sign-in/save/reload but used an API-relative URL without a base URL; correcting that probe produced a full pass. These were environment/verification issues.

### Finding-to-evidence map for the final source

Paths below are repository-relative. Frontend component paths are under frontend/src/components, backend test paths under backend/tests. Docker-dependent acceptance remains explicitly open.

| Finding | Implementing files | Final acceptance evidence/status |
| --- | --- | --- |
| CR-01 | KanbanBoard.tsx, KanbanColumn.tsx, KanbanCard.tsx, NewCardForm.tsx, ChatSidebar.tsx and page.tsx | BoardLifecycle.test.tsx plus reliability.spec.ts/kanban.spec.ts in 85-unit/42-browser passes: checkpoint and complete mutation lock, including late pointer/keyboard events. |
| CR-02 | scripts/start.ps1/start.sh | Default/custom loopback arguments passed stubs; final runtime image passed static E2E on 18084 and replacement persistence on 8080, with both loopback bindings inspected. |
| CR-03 | KanbanBoard save acknowledgements/Retry save | BoardLifecycle.test.tsx/KanbanBoard.test.tsx/reliability.spec.ts: failed save blocks chat, retained latest edits recover through retry/later complete save. |
| CR-04 | KanbanBoard logout checkpoint and page/api | Lifecycle units/reliability.spec.ts: two queued edits persist before logout; failed save/logout retains board/editor; expiry bypasses logout. |
| CR-05 | run-e2e.mjs, run-e2e.test.mjs, playwright.config.ts | Eight final infrastructure checks, owned 42-browser pass, no retained run directories, unchanged real local DB/independent sentinel hashes and normal Docker resource identities. Part 1 also records occupied-port/zero-request cases. Final disposable cleanup pending. |
| CR-06 | frontend package.json/package-lock.json, Oxlint tooling, Dockerfile | Final clean strict local and uncached Node 24 frontend-stage installs passed, with unchanged manifests/base digest, tools/browser passes and zero-advisory audit. |
| CR-07 | page, LoginForm, api and KanbanBoard lifecycle | page/LoginForm/api/BoardLifecycle units and auth.spec.ts/reliability.spec.ts pass server/network/401 and obsolete-response cases. |
| CR-08 | backend/app/models.py | test_board.py invalid-board parameter cases and test_ai.py::test_card_column_collision_from_model_is_not_saved passed; stored data unchanged. |
| CR-09 | KanbanBoard/Card and keyboardCoordinates.ts | Eleven coordinate units and 12 keyboard browser cases passed: reorder/populated/empty/scroll/cancel/nested controls, persistence, focus and locks. |
| CR-10 | backend/app/text_policy.py/main.py | test_ai.py reply-policy cases and test_no_emojis.py passed; assistant-only stripping preserves permitted user/card content. |
| CR-11 | backend/app/ai.py prompt | test_final_card_prompt_and_deletion_persist/test_ordinary_deletion_preserves_unrelated_cards passed; optional live scenario skipped. |
| CR-12 | backend/app/ai.py get_client | test_unconfigured_client_fails_before_sdk_construction, friendly-chat and board/auth cases passed with missing/empty key and dummy fallback; setup missing-key probe passed. |
| CR-13 | READMEs, DATABASE, FUTUREWORK, AGENTS and CLAUDE | Source reconciliation, nine-file link check, documented alternate-port setup/sign-in/save/reload, script parsing/stubs passed. |

All 13 fixes now have acceptance evidence in the final source: local suites, final static-image browser checks, same-volume replacement comparison and uncached Node 24 frontend-stage installation passed. Exact disposable-resource cleanup remains open through [Part6_Integrated_Verification.md](Part6_Integrated_Verification.md). Docker lifecycle actions were user-operated; the agent's Docker calls were targeted read-only inspections after readiness. Earlier image results were not used to replace final-image checks.

After synchronizing progress documentation, the repository character-policy test passed again (final-policy.xml); executable source remained unchanged from the tested snapshot. The sorted path/hash identity for its 70 non-documentation source files is DC1426E136EED4854201BB4AED96D959A97AFC4505039F7230F6410576C4345A, recorded in final-source-identity.json. Owned setup/E2E resources were cleaned up and the unrelated port-8000 listener remained present.

Optional live AI: **SKIPPED**, not selected; five test_live_ cases deselected, provider keys blank. Native Mac/Linux: **UNAVAILABLE** on Windows; shell parsing/stubs do not establish native runtime. Windows console Ctrl+C cleanup remains unverified as recorded in Part 1. Concurrent-client overwrite and structurally valid but unintended AI changes remain accepted future-work limitations.

### User-operated final build log diagnosis (12 October)

The user reported errors in the supplied build command. `.cache/part6/evidence/docker-build.log` shows a completed Next.js 16.4.0 static build and completed image export, naming and unpacking to pm-app-part6-manual-20261012:latest. Build reference: docker-desktop://dashboard/build/desktop-linux/desktop-linux/vo5c9glynmjd6l7lqvn8d5tlg. This build selected the docker driver, rather than the earlier docker-container driver. The user subsequently supplied image inspection: sha256:a81fdb6e05d1db0fd7db3a33a9e1b1286ffd2e3f1c5a2c8715f64fef5768a639, created 2026-10-12T14:03:48.4353204Z (16:03:48 Budapest). This matches the exported manifest-list digest. Disposable container startup/readiness and runtime checks remain pending; no Docker request was issued by the agent.

The NativeCommandError wraps ordinary initial progress from Docker's stderr. Reproduced the same formatting using a harmless Python fixture under Windows PowerShell 5.1.19041.6456, with exit 0. Merging streams inside cmd.exe before Tee-Object produced clean complete text and preserved both successful exit 0 and deliberate failed exit 7. Logging commands and Docker troubleshooting guidance were corrected; maintained PowerShell 7 is preferred. Evidence: logging-verification.json and logging-direct/merged/failure.log. No Docker command was executed by the agent.

The separate commit-information warning was diagnosed by running the exact Git work-tree probe as the user: Git rejected the sandbox-owned copied repository. It affects captured provenance; the successful build and recorded source hashes remain valid. No global Git trust setting was changed. Both the frontend strict npm install and backend locked uv install steps were CACHED, so fresh Node 24 installation/version evidence remains pending. Do not count this log as a fresh installation or as container-runtime verification.

### Static container acceptance and prepared persistence check

After the user supplied readiness, targeted read-only inspection confirmed container bb35085ed65278576010c938e3320faa5f4777952e17742e9143201405c3e484 uses the inspected final image a81fdb6e05d1db0fd7db3a33a9e1b1286ffd2e3f1c5a2c8715f64fef5768a639, publishes only 127.0.0.1:18084 -> 8000, mounts only pm-data-part6-manual-20261012 at /app/data, and has both provider keys blank. Container and volume were created at 14:11:13 UTC on 12 October; health returned ok. Evidence: container-inspection.json.

All 42 static-container Chromium tests passed in 27.8 seconds, with zero failures, flaky results or skips. External mode used exact reset opt-in, created no local E2E database/server, and mocked every chat. The final static frontend, authentication, persistence lifecycle and keyboard workflows passed on the final image. Evidence: container-e2e.json/log and container-summary.json under .cache/part6/evidence/.

Read-only before/after identity comparisons retained the normal pm-app container bb9e76c12a63d4fdb5e4a1dbc40beddf3107e6871fcd2fb7692ba9cdb4ee3f80, its image 727e6344c40af70e92142ca8f46532fcb279103b6bd4e90e182493b4058a901d, the pm-app tag and the original pm-data volume (created 10 October at 18:01:32 UTC), with unchanged mappings/mounts. Actual local development DB and independent sentinel-fixture hashes also remained unchanged. The normal app received no board tests. Evidence: normal-resources-before.json, normal-resources-after-browser.json and preserved-data-after-browser.json.

After all reset-based tests, a separate UI probe renamed the backlog column to Part 6 replacement persistence and added card Part 6 volume sentinel bb35085e. Successful PUT, exact GET comparison and reload retention passed. The complete returned five-column/nine-card board is saved as persistence-board.json; its SHA-256 is E031739F026FE15D181D2084346905079106DF533D72928F2CA2397640E8EA30. Sentinel card id: card-dsnajrmv5c1guj. Evidence: persistence-prepared.json (14:13:37 UTC). No reset helper was used by this probe.

The user can now replace only the first disposable container while retaining its test volume, using free default port 8080 (or 18085 if that port becomes occupied). The agent must compare the entire recorded board before any further reset helper. Replacement/default-port verification and cleanup remain pending. The final Node 24 clean-install evidence is also still pending because the first build reused its install layer; a frontend-stage-only uncached build will supply that evidence without replacing the tested runtime image or container.

### Replacement-container persistence accepted

The user stopped/removed only the first test container, confirmed port 8080 was free, and started the replacement with the same test volume. After the user supplied health ok, targeted read-only inspection confirmed replacement id 1ecd1daa79df2f8bb363a5e5b0d4d623b8ccc83e509055173be4b89b412b087b, created 2026-10-12T14:17:15.469323432Z, the same a81fdb6e05d1db0fd7db3a33a9e1b1286ffd2e3f1c5a2c8715f64fef5768a639 runtime image, loopback binding 127.0.0.1:8080 -> 8000, blank provider keys, and the same pm-data-part6-manual-20261012 volume created at 14:11:13 UTC. Evidence: replacement-inspection.json.

Sign-in succeeded and the complete GET board exactly matched persistence-board.json before any reset helper. The unique card and renamed column were visible and survived reload; comparison made zero board PUTs. The original five columns, all nine cards, titles/details and placement/order were preserved. Both custom 18084 and default 8080 publishing have now been inspected on separately created disposable containers. Evidence: persistence-comparison.json. Normal app/image/volume identities and local development/independent fixture hashes remain unchanged (normal-resources-after-replacement.json, preserved-data-after-replacement.json, replacement-summary.json).

Persistence is complete. Fresh Node 24 frontend-stage install evidence and exact disposable-resource cleanup remain pending. The separate pm-app-part6-install-20261012:latest tag is unused; the stage-only build in the verification guide supplies the missing uncached install evidence without changing the runtime tag, replacement container or sentinel volume.

### Fresh Node 24 installation accepted; cleanup pending

The user completed the uncached frontend-stage-only build and supplied image inspection. Saved node24-install-build.log confirms Node 24.21.0/npm 11.19.0 and an uncached npm ci --strict-peer-deps --engine-strict: 159 packages installed, 160 audited, zero vulnerabilities, exit through a completed install step in 13.7 seconds. Next.js 16.4.0 compiled, passed TypeScript and exported all four static pages; the frontend build completed in 4.8 seconds. Base digest d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20 matches the runtime image's Node stage.

Export, naming and unpacking completed for pm-app-part6-install-20261012:latest. Read-only inspection matched sha256:430d82a3c803a4a680ac734d287275f7742d58259b343f29db5f33368af78a12, created 2026-10-12T14:20:06.612373446Z. Build reference: docker-desktop://dashboard/build/desktop-linux/desktop-linux/pvyvnwu9l2r01odizoe2k9mmq. Evidence: node24-image-inspection.json and node24-install-summary.json. The known Git provenance warning recurred without an application/build failure; source hashes establish identity.

Final manifest/lock/Dockerfile hashes match the tested snapshot and workspace, and all 70 non-documentation source files remain unchanged. The stage-only image supplies clean Node 24 installation/build evidence; it did not replace the runtime image, replacement container or sentinel volume. The final runtime image independently passed all 42 static tests and exact replacement persistence. All 13 findings now map to concrete final acceptance evidence. No reported npm advisory remains; no suppression or compatibility bypass was added. Cleanup is the only remaining Part 6 completion item.

The final pre-cleanup comparison again confirmed unchanged normal pm-app container/image/tag and pm-data identities, plus unchanged actual development DB and independent sentinel hashes. Evidence: normal-resources-before-cleanup.json and preserved-data-before-cleanup.json. All local test servers/databases were already removed; user cleanup now targets only the replacement container, the Part 6 test volume and the two Part 6 test image tags.

---

Future changes to concurrent-client handling, account management, multiple boards, offline fonts or the AI board protocol remain separate work. Complete this plan within the approved MVP architecture and scope.
