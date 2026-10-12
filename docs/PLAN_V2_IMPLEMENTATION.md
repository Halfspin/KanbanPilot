## Part 1: Local deployment and isolated E2E tests

Prepared on 11 October 2026. Status: proposed implementation; no application changes or E2E runs have been performed for this document.

This explains how I would implement and verify Part 1 of [PLAN_V2.md](PLAN_V2.md), following Batch 1 of [Implementation_Strategy.md](Implementation_Strategy.md), findings CR-02 and CR-05 in [Code_Review.md](Code_Review.md), and the existing architecture in [PLAN.md](PLAN.md). The V2 decisions take precedence over the review comments suggesting server reuse or documentation alone for external targets.

### Current causes and intended behavior

Both production start scripts publish `PORT:8000`, which exposes the app on all host interfaces. The browser configuration starts FastAPI without `DB_PATH` and permits reuse of both existing servers. Its reset helper replaces the signed-in user's whole board, so an ordinary test run can overwrite development data or reach a different backend through a reused Next.js server.

I would retain the existing Docker architecture, fixed E2E ports, single test worker and seed-board reset. The changes would establish these two modes:

| Mode | Data and servers | Required behavior |
| --- | --- | --- |
| Ordinary `npm run test:e2e` | One freshly allocated temporary database; Playwright starts and stops both servers. | Ignore inherited development database paths; refuse occupied ports; remove the temporary directory after server shutdown. |
| External `E2E_BASE_URL` | A deliberately selected disposable instance, managed by whoever started it. | Require exactly `E2E_ALLOW_BOARD_RESET=1` before any request. Start no local servers, allocate no local database and delete no external resources. |

The external flag acknowledges that tests replace the board. It does not prove that a target is disposable. No test would use the developer's `pm-app`, `pm-data`, or normal database as a fixture.

### Planned file changes

| File | Change |
| --- | --- |
| `scripts/start.sh` | Publish `127.0.0.1:${PORT}:8000`. |
| `scripts/start.ps1` | Publish `127.0.0.1:${port}:8000`. |
| `frontend/scripts/run-e2e.mjs` (new) | Own the temporary directory and the lifetime of one Playwright invocation. |
| `frontend/package.json` | Route `test:e2e` through the runner; add a focused infrastructure-test command if needed. This is required to make the existing npm entry point safe. |
| `frontend/playwright.config.ts` | Validate the invocation, pass the isolated database to FastAPI, and refuse reuse of both servers. |
| `frontend/scripts/run-e2e.test.mjs` (new) | Use Node's built-in test runner for the invocation and cleanup regressions, outside the browser test directory. |
| `frontend/tests/helpers.ts` | Keep the reset behavior; update its comment to describe isolated/default and opted-in/external modes. No helper-only permission gate. |
| `frontend/AGENTS.md` | Document the runner, isolation, argument forwarding, occupied-port failures and external reset opt-in. |

No backend schema, board/auth behavior, Dockerfile listener or dependency upgrade is needed in this part. Dependency updates belong to Part 3.

### Implementation sequence

#### 1. Restrict the production publish address

Change only the Docker publish argument in each start script:

```sh
-p "127.0.0.1:${PORT}:8000"
```

```powershell
-p "127.0.0.1:${port}:8000"
```

Retain the default port 8080, the custom `PORT` option, container port 8000, runtime `.env` handling, and the persistent `pm-data:/app/data` mount. Keep uvicorn listening on `0.0.0.0` inside the container so Docker can reach it. Docker documents how a loopback publish address restricts access to the host. [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/)

The real start scripts replace `pm-app`, so verification would not execute their Docker commands against the developer's environment. I would check their argument construction with a temporary Docker stub, then test the resulting mapping on a distinctly named disposable container.

#### 2. Give one runner ownership of each temporary database

Use a small Node `.mjs` wrapper and Node built-ins; add no runtime dependency. Change `test:e2e` from `playwright test` to `node scripts/run-e2e.mjs`. Existing commands such as `npm run test:e2e -- -g "adds a card"` would continue to work because the wrapper forwards every argument.

In ordinary mode, the wrapper would:

1. Allocate exactly one directory with `mkdtemp(join(tmpdir(), "pm-e2e-"))` and derive an absolute `app.db` path inside it. Keep the returned directory in a local variable as the sole cleanup target.
2. Spawn the installed Playwright CLI with `process.execPath` and the resolved `@playwright/test/cli` entry point, using arguments `['test', ...process.argv.slice(2)]`. Set an explicit frontend working directory, inherited stdio, `shell: false` and `windowsHide: true`.
3. Pass its generated path as `E2E_DB_PATH` in the child environment, overriding any inherited value. The backend's actual `DB_PATH` would be set by the Playwright configuration, not by shell interpolation.
4. Await child completion, including spawn errors, test failures and startup/configuration failures. For a started child, wait for its `close` event.
5. In `finally`, remove only the directory this invocation created, after Playwright has finished stopping owned servers. Preserve the test/startup failure exit code, report cleanup failures with the exact directory, and make cleanup failure fail an otherwise successful run. Set `process.exitCode` after asynchronous cleanup; do not call `process.exit()` early.

In external mode, the wrapper would check the opt-in first and invoke Playwright without allocating a directory. Its cleanup would have no external database/container target.

The important order is:

```text
allocate run directory
  -> start Playwright
  -> start owned backend and frontend
  -> run tests, or report startup/test failure
  -> Playwright stops owned servers
  -> Playwright CLI closes
  -> remove owned run directory
  -> return the run result
```

I would not allocate in `playwright.config.ts`: configuration can be loaded in multiple processes. I would also not delete the database in a test worker or ordinary global teardown. Inspection of the installed Playwright 1.64.0 runner shows that web-server plugins start before global setup, and teardown reverses that order. A global cleanup can therefore run while servers remain alive; it may not register at all if startup fails first. The outer runner covers both cases. Playwright's server plugin awaits process cleanup, including its Windows process-tree termination, before the CLI finishes. Node documents `close` as occurring after process exit and stdio closure. [Node child-process lifecycle](https://nodejs.org/docs/latest-v24.x/api/child_process.html#event-close)

Orderly interruption should keep the wrapper alive until Playwright's own shutdown completes. Do not forward interruption using `child.kill('SIGINT')` on Windows, where Node implements it as forced termination. Verify Ctrl+C separately on available platforms. A forced OS kill or power loss cannot guarantee `finally` cleanup; record that boundary and identify any retained run directory rather than deleting arbitrary temporary paths.

#### 3. Make the Playwright configuration fail before unsafe use

At configuration evaluation, before exporting server/test options:

- If a nonempty `E2E_BASE_URL` is supplied without `E2E_ALLOW_BOARD_RESET === '1'`, throw a short error explaining the destructive reset and required disposable target. Apply this check in the config as well as the wrapper so direct Playwright commands cannot bypass it. This must run before readiness checks, login or any test request.
- For ordinary mode, require the wrapper's absolute `E2E_DB_PATH`. A direct `npx playwright test` without it must fail with an instruction to use `npm run test:e2e`; never fall back to `backend/data/app.db`.
- Keep the config free of allocation and deletion side effects. Repeated config loading must reuse the same supplied path rather than creating another directory.

For ordinary mode, configure the existing two servers explicitly:

| Setting | Backend | Frontend |
| --- | --- | --- |
| Command | uv-managed uvicorn, on `127.0.0.1:8001` | Existing Next.js dev command, on `127.0.0.1:3000` |
| Working directory | Explicit backend directory | Explicit frontend directory |
| Environment override | `DB_PATH` = generated absolute path; no `.env` load and no live OpenRouter key needed | `BACKEND_URL=http://127.0.0.1:8001` |
| Ready URL | `http://127.0.0.1:8001/api/health` | `http://127.0.0.1:3000` |
| Reuse | `reuseExistingServer: false` | `reuseExistingServer: false` |

The generated backend `DB_PATH` must override an inherited `DB_PATH`, including one intentionally supplied by the regression fixture. Pass it with `webServer.env`; paths with spaces must not become shell command fragments. Preserve `workers: 1`, Chromium, the existing timeouts, trace retention and default browser base URL. Let Playwright own server processes rather than adding a second process supervisor. Its documented server settings cover environment overrides, readiness, server reuse and shutdown. [Playwright web servers](https://playwright.dev/docs/test-webserver)

For external mode, use the approved URL and omit `webServer` entirely. A port collision in ordinary mode must fail; it must not trigger a fallback to another port or external target. A separately supplied opt-in flag must not enable ordinary server reuse.

#### 4. Keep resets explicit and document the supported commands

`signInWithSeedBoard()` can still PUT the seed board before each Kanban/chat test. Isolation and the early configuration gate make that reset safe within the chosen mode; placing the gate only in this helper would miss authentication tests that send requests without calling it.

Document ordinary runs and filtered runs from `frontend/`:

```text
npm run test:e2e
npm run test:e2e -- -g "adds a card"
```

For a separately created disposable container on example port 18084:

```sh
E2E_BASE_URL=http://127.0.0.1:18084 E2E_ALLOW_BOARD_RESET=1 npm run test:e2e
```

```powershell
$env:E2E_BASE_URL = "http://127.0.0.1:18084"
$env:E2E_ALLOW_BOARD_RESET = "1"
try { npm run test:e2e }
finally {
    Remove-Item Env:E2E_BASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_ALLOW_BOARD_RESET -ErrorAction SilentlyContinue
}
```

Clarify that external mode resets the selected board and that its creator owns container/volume cleanup. Explain that busy ordinary ports are an error, and that ordinary direct CLI runs should use the npm wrapper. Update Part 1's evidence only after implementation and verification; keep historical results in the review and original plan as historical.

### Testing approach

I would add focused invocation tests outside Playwright's `tests/` directory, using Node's built-in runner. These tests would launch real subprocesses and disposable fixtures for observable behavior; there is no need to mock every implementation call or add a test framework. Any test-only Playwright failure spec would live in a temporary fixture, not become a permanently failing browser test.

Do not run the current unsafe browser command as a baseline. First implement the runner, config guards and no-reuse settings; verify early rejection and resource ownership, then execute the suite.

| Check | How I would prove it | Passing evidence |
| --- | --- | --- |
| Script syntax | Parse both `.ps1` files without executing them; run `sh -n` on both `.sh` files where available. | No parse errors; unavailable native shells recorded explicitly. |
| Default/custom script arguments | Run each start script with a temporary Docker stub that only records arguments, once without `PORT` and once with a custom value. | One publish argument contains `127.0.0.1:8080:8000` or the requested custom port; the production volume argument remains present. No real Docker replacement occurs. |
| Actual Docker access | Build a unique test image, start a unique container with a test-only volume and loopback publish argument, inspect its binding, then check `/api/health`, login and the browser suite. | `HostIp` is `127.0.0.1`; localhost works; opted-in container E2E passes with mocked chat. Use an available custom port; exercise 8080 only if free, otherwise record that runtime case as unavailable. |
| Fresh directory per invocation | Observe the runner's reported owned directory in two sequential ordinary runs. Check the backend creates `app.db` inside each directory. | Distinct absolute paths, one allocation per run, same database shared by all workers/tests in that run, no previous run's board carried forward. |
| Development data preserved | Create an independent fixture database and sentinel board with the existing backend code; snapshot it, then launch ordinary E2E with inherited `DB_PATH` pointing at that fixture. | The backend uses the generated run path instead; the sentinel board and fixture file remain unchanged. Never use the real development database for this test. |
| Backend port occupied | Bind an owned fixture service to 8001, then invoke the runner. | Clear nonzero startup failure, no login/board reset or test execution, fixture service remains alive, temporary directory removed. |
| Frontend port occupied | Bind an owned fixture service to 3000 while leaving 8001 free, then invoke the runner. | Clear failure; any backend already started by this invocation stops; fixture service remains alive; temporary directory removed. |
| External target not authorized | Use an owned counting HTTP fixture as `E2E_BASE_URL`; omit the flag, then try values such as `0` and `true`. Test the wrapper and direct CLI config paths. | Nonzero configuration result and **zero target requests**, including readiness/login requests. Only exact `1` permits execution. |
| Authorized external target | Run against a separate disposable instance with the exact flag. | Suite succeeds, intended seed/reset requests occur, no local test database or local servers are created, and the runner leaves external resources alone. |
| Successful cleanup | Run ordinary E2E to completion; observe server shutdown and directory removal. | Both owned processes stop before deletion; run directory is absent, ports are released, traces/results remain available outside the deleted database directory. |
| Failing cleanup paths | Force a browser assertion failure, backend startup failure, and frontend startup failure after backend launch, using owned temporary fixtures. | Nonzero result is preserved; all started owned services stop; database directory is removed. Repeat on Windows to expose open-file/order errors. |
| Config/spawn failure | Reject a missing ordinary run path and use a controlled child-start failure for the runner. | No unsafe backend starts; any allocated directory is removed; the error remains visible. |
| Paths and argument forwarding | Use a temporary root containing spaces and run a filtered selection through the npm entry point. | The backend receives the complete absolute path; only selected tests run; quoting does not alter paths or arguments. |
| Orderly interruption | Interrupt an owned run using the available platform's normal console mechanism. | The wrapper waits for Playwright shutdown; owned services stop and directory cleanup completes. Record untested platforms and forced-kill limitations. |

For occupied-port checks, Playwright may GET a readiness URL to detect the existing service. Those checks should prohibit test execution and data-changing requests, not incorrectly require zero readiness GETs. The unauthorized external-target check is stricter: configuration must fail before any target request at all.

Use process completion, readiness responses and explicit fixture events rather than timing sleeps. Cleanup assertions must distinguish owned servers from the occupied-port fixtures, which must not be killed. Keep logs and traces outside the database directory so a failed run remains diagnosable after cleanup.

For container resources, create and record exact test-only names, stop/remove only those containers, then remove only their test volume and image. Do not load the real `.env` into deterministic tests. Existing chat E2E tests intercept `/api/chat`, so they require no live provider request. Record the original app and volume identities before and after verification to confirm they were preserved.

### Execution and completion evidence

After the new infrastructure checks pass, I would run:

1. The focused Node infrastructure tests from `frontend/`, for example `node --test scripts/run-e2e.test.mjs`.
2. `npm run test:unit` and `npm run lint` from `frontend/`.
3. Ordinary `npm run test:e2e` through the safe wrapper.
4. The opted-in browser suite against the separately built disposable Docker image, preserving static export and the documented Google Fonts network requirement.
5. `uv run pytest -k "not test_live_"` from `backend/`, without loading `.env`, including the repository no-emoji check.

Record actual commands, exit statuses, run paths/resource names, server-shutdown evidence and platform limitations beneath Part 1 in `PLAN_V2.md`. Any required unavailable check remains unchecked with its reason. Do not use historical passing tests to close these changes.

- [ ] Both production scripts publish to loopback and preserve default/custom port behavior.
- [ ] Ordinary runs allocate one owned temporary database and override inherited development paths.
- [ ] Both servers reject reuse; occupied-port fixtures are preserved.
- [ ] External targets require the exact opt-in before any request, including direct CLI use.
- [ ] Success, startup failure and test failure stop owned servers before directory deletion, verified on available platforms.
- [ ] The independent sentinel fixture and real application resources remain unchanged.
- [ ] Guidance and recorded evidence describe the implemented result; unavailable checks have explicit status.

Part 1 is complete only when those behaviors are implemented and demonstrated. This document specifies the work; it does not mark the implementation or its tests complete.


---

## Part 2: Reliable saves, chat, logout and authentication

Prepared on 11 October 2026. Execution update: Part 2 complete. Application changes, unit tests, isolated development-browser verification and fresh static Docker verification passed; the user confirmed manual test-resource cleanup. See the execution record in [PLAN_V2.md](PLAN_V2.md) and [manual Docker instructions](Part2_Docker_Verification.md). The design below records the original implementation approach.

This implements the design of Part 2 in [PLAN_V2.md](PLAN_V2.md) and Batch 2 in [Implementation_Strategy.md](Implementation_Strategy.md), addressing CR-01, CR-03, CR-04 and CR-07 in [Code_Review.md](Code_Review.md). Keep the architecture and product scope in [PLAN.md](PLAN.md). The V2 requirement for a manual save retry takes precedence over the review comment proposing reload alone.

### Current causes and intended behavior

| Current source path | Cause | Intended behavior |
| --- | --- | --- |
| `KanbanBoard.persist()` and `handleChat()` | The save catch returns normally, so a settled queue is mistaken for successful persistence. | Chat/logout require acknowledgment of the exact latest board, not just queue completion. |
| `handleChat()` and child controls | Only the chat input is disabled; board edits can continue during both the save wait and the AI request. | One board-owned lock freezes mutation and save enrollment before the first wait and until the operation settles. |
| Header logout and `Home.handleLogout()` | Logout clears the session without draining saves; the same callback is also used for protected API 401 responses. | Explicit logout saves first and awaits confirmation. Confirmed expiry clears local auth directly, without another logout request. |
| `api.ts`, `Home` and `LoginForm` | Session checking masks server errors as signed out; rejected requests are uncaught; logout ignores HTTP status. | Each auth operation distinguishes its expected auth result from a connection/server failure and presents an actionable state. |

These changes belong together because the save checkpoint, operation lock and authentication lifetime share ownership. No backend revision protocol, schema change, global state store, automatic retry loop or dependency upgrade is needed. The lock protects the supported single-tab workflow; other tabs and direct API clients remain outside this guarantee.

### Planned file changes

| File | Change |
| --- | --- |
| `frontend/src/components/KanbanBoard.tsx` | Own immutable board checkpoints, serialized saves, manual retry, chat/logout locking, editor preflight and session-expiry handling. |
| `KanbanColumn.tsx`, `KanbanCard.tsx`, `NewCardForm.tsx` in the same component directory | Pass and obey `disabled`, guard handlers, disable drag hooks, retain form drafts and report existing-card editor state. |
| `frontend/src/components/ChatSidebar.tsx` | Obey the board lock as well as its own loading state; distinguish a save prerequisite failure from a chat request failure. |
| `frontend/src/components/LoginForm.tsx` | Catch login failures, distinguish 401, retain credentials and prevent duplicate pending submissions. |
| `frontend/src/app/page.tsx` | Keep auth ownership in `Home`; show session checking/errors, await explicit logout, and provide a separate expiry callback. |
| `frontend/src/lib/api.ts` | Apply status checking consistently to auth helpers while preserving network rejections. |
| Existing component tests; new `frontend/src/lib/api.test.ts` and `frontend/src/app/page.test.tsx` | Add deterministic request ordering, failure/recovery, lock and auth lifecycle coverage. Update existing callback/status fixtures. |
| `frontend/tests/kanban.spec.ts`, `chat.spec.ts`, `auth.spec.ts` | Add browser regressions after Part 1 isolation is implemented and verified. |
| `frontend/AGENTS.md` | Update the implemented save, operation and auth behavior after verification. |

Backend routes already commit a successful PUT before returning and persist an AI board before returning it. Existing backend tests remain useful contract coverage; Part 2 should not change those routes.

### Implementation sequence

#### 1. Represent acknowledgment of a specific board

Retain the existing promise queue and whole-board saves. In `KanbanBoard`, keep three small snapshot refs alongside the rendered board:

- `latestBoard`: the latest accepted immutable board, including a column title that has changed but not blurred.
- `acknowledgedBoard`: the snapshot last successfully stored, initially the board returned by GET.
- `lastEnqueuedBoard`: the snapshot most recently enrolled for saving, initially the loaded board. This distinguishes an unqueued rename from a failed request that already ran.

Use immutable snapshots so identity can identify the exact submitted board without JSON comparisons or server revisions. All accepted board changes update `latestBoard` synchronously before updating React state. Mutation handlers derive their next snapshot from that ref, avoiding a stale render's board when events happen close together. Read/write these refs in handlers and effects, not during rendering. Use React state for displayed errors and pending status. Place all new hooks above the existing loading-state return. [React ref guidance](https://react.dev/reference/react/useRef)

Each queued save captures its snapshot. On HTTP success, set `acknowledgedBoard` to that submitted snapshot. On failure, retain the local board, record a save error and leave the acknowledged snapshot unchanged. Catching the failure may keep the queue usable, but must never mark it saved. A later successful complete snapshot clears the save error only if it is also the current `latestBoard`; an older successful request cannot clear a newer board's failure.

Keep error ownership separate: board-load/save errors in the board, chat errors in the sidebar, explicit logout errors in the board's auth area, and session-check/login errors in the page/form. Successful save recovery clears only the save error.

Add one **Retry save** button to the save-error area. It enqueues the latest full board through the same queue, preserving every local change if it fails again. Disable/guard it while any queued save is outstanding and throughout chat/logout; a small pending-job count can supply both the synchronous guard and displayed availability. Return without saving if the latest board is already acknowledged. This prevents duplicate retries of an outstanding/already-saved snapshot. A later successful normal edit also recovers because its full snapshot contains retained earlier edits. Reload guidance must say that reloading returns to stored data and loses unsaved changes; do not reload automatically.

A rejected response does not prove the server rolled back: a write may have committed before a connection was lost. Treat it as unacknowledged. Retrying the latest complete board is the existing replace operation, not an additional card creation.

#### 2. Acquire one lock and freeze a complete save checkpoint

Use a board-owned operation value, `null | 'chat' | 'logout'`, with a ref for synchronous exclusion and state for rendered controls/status. Acquire the ref before the first asynchronous wait; a second or competing attempt is refused without enrolling saves or sending requests. A refused chat rejects with controlled explanatory text rather than returning an undefined reply. Release the lock in `finally` on every path while the board lifetime remains active.

Both operations use the same checkpoint preparation:

1. Acquire the operation lock synchronously.
2. Apply the chat editor preflight described below, when applicable.
3. If `latestBoard` differs from both `acknowledgedBoard` and `lastEnqueuedBoard`, enroll that latest snapshot once through a private checkpoint path. This includes a pending column rename while avoiding a PUT for an already-saved AI board. Do not automatically retry an already-enrolled failed snapshot merely because chat/logout was attempted.
4. Capture the queue and the exact latest snapshot. From this point, no UI-driven path may enroll another save; previously captured jobs may finish.
5. Await the captured queue, then re-read the live acknowledgment and lifetime. Continue only if the checkpoint snapshot was successfully acknowledged and the session remains valid. Do not consult an error value captured before the wait.
6. Run the dependent request while retaining the lock, then release it in `finally`.

Only checkpoint preparation can enroll the pending rename after lock acquisition. Guard every ordinary enrollment path, including blur and Retry save. A blur caused by disabling the focused title input must therefore be harmless, whether it occurs before or after queue capture. If an ordinary blur already enrolled the title, `lastEnqueuedBoard` prevents a duplicate checkpoint PUT. Ordinary rename blur also saves only a new, unqueued snapshot; refocusing/blurring an unchanged title must not implicitly retry a failed save.

| Entry point | Lock enforcement |
| --- | --- |
| Drag start/end and column/card drag hooks | Disable sortable/droppable hooks and guard handlers. Invalidate the active drag gesture and clear its overlay when locking; its later end event must be ignored even after the operation unlocks. |
| Column title change and blur | Disable input and guard both callbacks; blur cannot append a save after capture. |
| Add/edit/delete buttons and already-open forms | Disable controls, inputs, submit/cancel actions and guard handlers; a blocked submission must not clear the draft or close the form. |
| Retry save | Disable and guard before entering the queue. |
| Chat and logout | Each checks the same operation ref, so repeated or competing attempts issue no duplicate request. |

Pass `disabled` through existing components. Preserve the current omission of drag attributes/listeners from an editing card. Keep reading, scrolling and non-mutating sidebar visibility available. Show brief statuses such as "Saving changes before chat...", "Waiting for the assistant..." and "Saving changes before signing out..." using the approved colors. Adding keyboard movement remains Part 5; these guards must also apply to that later sensor.

#### 3. Preserve drafts without submitting them implicitly

Keep add-card and card-editor values in their existing component state while controls are locked. Do not reset fields, close forms or submit drafts when `disabled` changes. Add-card forms remain under the fixed column ids, so their drafts survive a returned AI board.

Existing-card editors need one additional preflight rule. They currently live inside a card keyed within its column. An AI move recreates that card component in another column; an AI deletion removes it. Disabled props alone cannot preserve its unfinished draft through either result.

I would therefore report open/closed editor state to the board with a stable synchronous registration callback and a set of editing card ids, since multiple editors can be open. Refuse chat while any existing-card editor is open. Show "Save or cancel the open card edit before using chat." Keep the editor and its values intact; send no chat request. Register on Edit rather than waiting for an effect; clear registrations on Save, Cancel or component removal. This is the smallest draft-preserving choice with the current component ownership and avoids adding a draft store or deleted-card recovery UI.

An open card editor can still remain locked during an explicit logout attempt; failed saves/logout must restore access to the same draft. A successful explicit logout ends the in-memory editing session. Unsubmitted drafts are never included in the persisted board automatically. Test the editor preflight separately from the full operation lock, including add forms and open editors during logout.

#### 4. Complete chat and explicit logout through the checkpoint

For chat, prepare and validate the checkpoint before calling `sendChat`. If persistence is unacknowledged, retain the save error and reject with fixed UI wording explaining that the message was not sent and Retry save is needed. Keep the existing promise-based `onSend` interface. Add a small shared `BoardOperationError` for controlled save-required, editor-open and operation-busy refusals. The sidebar recognizes this error; other failures retain the existing connection-error wording. Do not display arbitrary transport-error messages or label a refused message as an OpenRouter/network failure.

While the request is pending, board mutations, Retry save and logout stay locked. When the response includes a board, set the displayed board and all three snapshot refs to that returned board. The backend already saved it, so issue no PUT. A reply-only response or the existing friendly backend failure with `board: null` leaves the checkpoint unchanged and displays the reply. HTTP/network errors leave local state intact and show a chat error. Every result releases the lock, and normal edits resume.

For explicit logout, change the board callback contract to `onLogout: () => Promise<void>`. The board prepares the same checkpoint, then awaits the page callback. The page awaits a successful `logout()` response before clearing the username. Save failure sends no logout request. Logout failure keeps the board mounted, retains drafts/local state, shows an auth error, releases the lock and permits another attempt. A failed attempt must not announce that the session was cleared.

No confirmation dialog is required; confirmation here means a successful endpoint response. A lost logout response leaves the actual cookie state uncertain until a later authenticated request/session check. Keep the UI mounted rather than claiming success; the backend's existing logout is idempotent, so another explicit attempt is safe.

#### 5. Separate session expiry and ignore obsolete work

Add `onSessionExpired` separately from explicit logout. A confirmed 401 from board GET, PUT or chat invalidates that board lifetime immediately, then clears local auth once through the new callback. It must not await the failed queue, run checkpoint preparation or call `/api/logout`. Explain that unsaved changes were not confirmed saved; do not claim recovery through an expired session.

Queued PUTs check their captured board lifetime before starting. After expiry/unmount, skip jobs that have not started, ignore old success/error completions and prevent dependent chat/logout from starting. An old response must not replace a newly mounted board or sign out a newly authenticated session.

Use a small per-board lifetime marker and effect cleanup; each request/job captures the marker that created it. A fresh effect must not reactivate old work, including React development Strict Mode's setup/cleanup cycle. For the initial session check, an effect-local cancellation flag is sufficient. This follows React's documented cleanup approach for asynchronous response races. [React effect cleanup](https://react.dev/reference/react/useEffect#fetching-data-with-effects)

These guards suppress obsolete frontend effects and unstarted jobs. They cannot cancel a backend write already accepted by the server, and do not replace a concurrent-client revision protocol.

#### 6. Make auth requests and states explicit

Preserve the existing helper shapes where practical and use `ApiError` for unexpected unsuccessful HTTP responses; ordinary fetch/parse rejections still reach component catches.

| Helper/UI | Proposed contract and recovery |
| --- | --- |
| `getMe()` | Return username on success and `null` only on 401. Throw `ApiError` for other unsuccessful statuses. |
| Initial `Home` check | Render "Checking session..." while pending. On network/server failure show a connection error with a reload instruction, rather than a blank page or login. Ignore obsolete effect responses. |
| `login()` | Preserve `true` on success and `false` only for 401; throw `ApiError` for other unsuccessful statuses. |
| `LoginForm` | Catch rejection/500 and show a connection/server error distinct from invalid credentials. Retain fields, release pending state and allow resubmission. Capture submitted credentials and use a synchronous pending guard plus disabled controls to prevent duplicate requests. |
| `logout()` | Return `Promise<void>` only after a successful HTTP response; throw on any unsuccessful status. The page propagates failure to the board and clears auth only on success. |
| Protected API 401 | Use the immediate expiry path. A login 401 remains invalid credentials; an explicit logout failure remains an error, not evidence of protected-session expiry. |

Keep auth ownership in the existing page and avoid extracting a new authentication framework for these changes. Update tests that currently assert `onLogout` on 401 to assert `onSessionExpired` instead; update logout mocks to return promises and login fixtures to include realistic status values.

### Testing approach

Extend the existing Vitest/Testing Library setup with a small deferred-response helper and an ordered request/payload log. Keep a cloned simulated stored board: successful controlled PUT completion commits its captured payload; rejected/500 fixture responses do not commit. GET reads that fixture state. Assert requests, rendered state and saved payloads, not internal ref names.

Resolve/reject deferred promises inside `act`, and wait for observable request/UI transitions. Avoid sleeps and `networkidle` as proof of ordering. Check absence of a dependent request after the relevant event/promise phase has flushed. Use parameterized chat/logout cases for their shared checkpoint behavior, with separate tests for their different responses.

| Check | Controlled sequence | Passing evidence |
| --- | --- | --- |
| Two saves before chat/logout | Hold PUT 1, accept a second board edit, then start the operation. Release PUT 1, observe PUT 2, then release it. Hold the dependent response separately. | Only one PUT runs at a time; lock begins before the save wait; chat/logout starts exactly once after both acknowledgments and observes both edits. Lock remains during the dependent request. |
| Latest save failure | Reject or return 500 for the latest PUT, then attempt each dependent operation. | No chat/logout request; local edits remain; save error appears; lock releases for recovery. |
| Retry failure and recovery | Retry the latest complete board first with failure, then success; attempt another retry while saving and after acknowledgment. | Payload contains all retained edits; failure preserves them; success clears only the save error and allows chat/logout. Blocked/redundant retries add no PUT. No reload is required. |
| Recovery through a later edit | Fail an earlier PUT, then succeed a later full-board edit containing it. Also test an older success followed by a newer failure. | Latest success recovers the earlier failure; older success cannot establish acknowledgment of a newer failed snapshot. |
| Pending rename | Change a focused title and start the operation without a normal blur first; trigger a delayed blur after capture. | Title is stored before the dependent request; blur enrolls no late or duplicate PUT. Cover ordinary click/blur order too. |
| Complete lock | Attempt rename, CRUD, pointer drag, form submits/cancels, Retry save, repeated operations and competing chat/logout during both wait phases. End a previously active drag after unlock too. | Controls are disabled; callbacks accept no mutation; no additional PUT/dependent request. A canceled drag cannot commit after locking or after unlock. |
| Draft preservation | Open add/card forms and type values. Exercise add drafts during chat and card drafts during a failing logout; attempt blocked submissions. | No automatic save/close/reset; values remain after unlock. Chat with an open card editor is refused without losing its draft, and becomes available after Save/Cancel. |
| AI board acknowledgment | Return a changed AI board, then start a further operation before a manual edit; subsequently make one manual edit. | AI board is displayed and already acknowledged; no extra PUT for applying it. The later manual payload derives from that board. |
| Chat result paths | Return a plain reply, friendly backend failure, HTTP 500 and rejected fetch in separate cases. | Appropriate reply/error is visible; checkpoint remains correct; controls unlock; another action works. Save-prerequisite errors are not mislabeled as provider failures. |
| Logout result paths | Complete saves, then hold/succeed, reject or return 500 for logout. | Auth changes only after success. Failure retains mounted board/drafts, shows an error and allows retry; successful re-login reads both earlier edits. |
| Protected API 401 | Return 401 during load/save/chat; include another unstarted queued save. | Expiry callback occurs once, explicit logout is never called, remaining queued PUTs/dependent requests do not start, and login explains the expired session without claiming edits were saved. |
| Obsolete response | Unmount/invalidate an old board, mount a new session, then complete old load/save/chat with success or 401. Exercise session-check cleanup under Strict Mode. | New board/auth is unchanged; no old AI board, error or auth callback is applied. |
| Auth helper statuses | Use realistic response statuses for success, 401 and 500, plus fetch rejection. | Only `/api/me` 401 means signed out; login 401 means invalid credentials; other failures reject and are caught. Logout cannot silently succeed on 500. |
| Auth UI recovery | Hold the session check; fail it. Fail login and resubmit with the retained fields; repeat submission while pending. | Visible pending/error states; no blank screen or unhandled rejection; one pending login request; accurate auth state after retry. |
| Error independence | Produce an auth/chat error, then recover a save; test save failure followed by a blocked chat. | Recovering one operation does not clear another's error or replace a save failure with a misleading chat-network message. |
| Existing behavior | Retain existing login/logout, CRUD, rename-on-blur, chat history and no-redundant-PUT tests. | Existing normal behavior remains covered with updated promise/status/expiry contracts. |

For synchronous exclusion, include a focused case where two operation callbacks are attempted before React has rendered the disabled state. For mutation guards, use a captured child callback or controlled drag event to represent an event already in flight; assert visible board and request log remain unchanged. Disabled-control checks alone do not prove that race is closed.

### Isolated browser verification after Part 1

Run no browser regressions until Part 1's safe runner and isolation checks are complete. Then use owned development servers/disposable data and repeat the critical cases against the static build in the separate test container.

Intercept PUT/chat/logout with explicit request gates. For successful save-order tests, release intercepted PUTs to the real disposable backend and read `/api/board` through the authenticated test context before allowing the dependent request to finish. Verify the latest board and request order, then reload or sign in again to verify persistence. For failure tests, deliberately reject/fulfill only the selected intercepted request and confirm retained UI changes plus successful manual retry.

Keep AI requests mocked. A mocked chat response containing a board must model the backend's save-before-response contract if the test asserts persistence after reload: write that board to the disposable backend from the test fixture before returning the mocked reply. Do not mistake a browser-only response for evidence that the server persisted an AI result, and do not count the fixture write as a frontend redundant PUT.

Use the browser for actual pointer locking, focused-input blur order, disabled/open forms, failed-save retry, auth network errors and save-before-logout persistence. Unit tests carry the exhaustive callback/error combinations. Keep traces/request logs outside the disposable database directory and preserve all developer containers, volumes and databases.

### Execution and completion evidence

During implementation, first add focused regressions for the identified causes and run them with mocked APIs. Implement the shared lifecycle as one coherent change; do not temporarily call explicit logout from the expiry path or ship only a disabled sidebar button.

After focused checks pass, I would run:

1. The focused API, page, board, sidebar and login unit tests from `frontend/`.
2. The complete `npm run test:unit` and `npm run lint` checks.
3. Safe ordinary E2E through Part 1's runner, followed by the critical regressions against a separately built disposable container. Verify reload/re-login persistence as well as request ordering.
4. Existing non-live backend tests with `uv run pytest -k "not test_live_"` from `backend/`, without loading `.env`, including the repository no-emoji check. Preserve the build-time font/network requirement when building the static container.

Record actual commands, results, request ordering, failure/retry outcomes and unavailable checks under Part 2 in `PLAN_V2.md`. Update frontend guidance to match the implemented result. Keep original MVP results historical; this plan does not itself close any finding.

- [x] The latest visible board is distinguished from the last acknowledged snapshot; queue settlement alone cannot authorize an operation.
- [x] Failed saves preserve edits, block chat/logout and recover through manual retry or a later successful full-board save.
- [x] One synchronous lock covers both the checkpoint wait and dependent request, including every mutation/enrollment entry point.
- [x] Pending renames reach the checkpoint; late blur cannot enroll another save.
- [x] Drafts are not silently submitted or cleared; open card editors receive the documented chat preflight.
- [x] Returned AI boards are recorded as saved without a redundant PUT; every chat result releases the lock.
- [x] Explicit logout changes auth only after acknowledged persistence and a successful logout response.
- [x] Confirmed expiry takes a separate immediate path; obsolete/unstarted work cannot affect a new session.
- [x] Session-check, login and logout failures have visible, accurate recovery states with no unhandled rejection.
- [x] Focused and isolated integration evidence is recorded, and unavailable checks remain explicitly unchecked. Local and fresh Docker evidence and the user's cleanup confirmation are recorded in PLAN_V2.md.

Part 2's behaviors have been implemented and demonstrated locally and against the fresh static Docker image. The user confirmed manual test-resource cleanup; Part 2 is complete.

---

## Part 3: Current frontend dependencies

Prepared on 11 October 2026. Execution update, 12 October: Part 3 complete. Local implementation, strict locked installation, unit/coverage/lint/type checks, static build, isolated development E2E, the fresh Node 24 Docker installation/build and all 30 external-container tests passed. Docker used Node 24.21.0/npm 11.19.0; the user confirmed removal of the disposable container, volume and image. The user's priority for security and current software supersedes the originally proposed matching ESLint configuration: current native Oxlint rules replace the lint packages that require end-of-life ESLint and older TypeScript. See [Part3_Dependency_Update.md](Part3_Dependency_Update.md), the Part 3 execution record in [PLAN_V2.md](PLAN_V2.md) and [manual Docker instructions](Part3_Docker_Verification.md). The design below records the original approach.

This follows Part 3 of [PLAN_V2.md](PLAN_V2.md) and Batch 3 of [Implementation_Strategy.md](Implementation_Strategy.md), addressing CR-06 in [Code_Review.md](Code_Review.md). Complete Parts 1 and 2 first, and keep the dependency update separate from their behavioral changes.

### Current causes and intended behavior

The manifest and lockfile retain the versions identified in the review. Installing within their existing ranges is insufficient to establish that the app uses current stable releases or security fixes. The review's audit and suggested versions are dated evidence, not targets for a future installation.

I would select releases at implementation time, resolve compatible package groups, regenerate the lock through npm and prove that both the development tools and Node 24 Docker build work. The production architecture remains a static Next.js export served by Python; development/build dependency exposure still requires assessment.

### Planned file changes

| File | Change |
| --- | --- |
| `frontend/package.json` | Update verified direct dependencies, preserving their runtime/dev classifications and the safe test entry points from Part 1. |
| `frontend/package-lock.json` | Regenerate through npm and review the resulting resolved dependency tree. |
| `frontend/vitest.config.ts`, `eslint.config.mjs`, `next.config.ts`, test setup/types | Change only configuration or test API usage required by the selected releases and demonstrated migration failures. |
| `docs/PLAN_V2.md` | Record selected versions, compatibility evidence, migration changes, checks and advisory dispositions. |

No backend upgrade or switch to a Next.js production server is part of this change.

### Implementation sequence

#### 1. Establish dated release and audit evidence

Before modifying packages, record the checkout revision, local Node/npm versions, Docker's Node 24 stage and current manifest/lock versions. From `frontend/`, run:

```text
npm outdated --json
npm audit --json
npm ls --depth=0
```

Preserve output and exit statuses. Outdated/audit reports can exit nonzero because they found outdated or affected packages; distinguish that result from registry/network failure. Do not describe an unavailable registry check as a clean result.

For every direct package, inspect registry dist-tags, the proposed exact release's `engines` and peer dependencies, and its official release/migration notes. Use `npm view` for those metadata fields. `wanted` is constrained by the current manifest range; `latest` is a registry tag and is not necessarily the highest numbered release. Exclude prereleases from ordinary selection. [npm outdated](https://docs.npmjs.com/cli/v11/commands/npm-outdated/), [npm view](https://docs.npmjs.com/cli/v11/commands/npm-view/)

Record a selection table containing package/group, current resolved version, selected version, checked date, official source and Node/peer compatibility. Verify requirements against Node 24 as well as the local runtime. If a current stable release cannot satisfy the specified runtime, record the incompatibility and required decision rather than forcing installation or labeling an older release current.

#### 2. Update compatible groups and regenerate the lock

| Group | Selection rule |
| --- | --- |
| Next.js and `eslint-config-next` | Use matching releases and review the applicable official upgrade notes. Preserve static export and development API rewrites. |
| React and React DOM | Use matching releases; verify Next.js, Testing Library and dnd-kit peer compatibility. Review matching React type packages. |
| Vitest and `@vitest/coverage-v8` | Use matching releases with a supported React plugin/Vite combination; retain jsdom tests, aliases and setup. |
| Other direct packages | Review dnd-kit, Tailwind, Playwright, ESLint, TypeScript, jsdom, Testing Library, utility and type dependencies against current published releases and compatible peers. |

Vite is currently resolved transitively. Do not add a direct Vite dependency solely to force its version; first update the packages that require it and inspect the resulting tree. Keep the existing dnd-kit package/API family unless a demonstrated migration or security requirement demands a change. [Next.js upgrades](https://nextjs.org/docs/app/guides/upgrading), [Vitest migration guide](https://vitest.dev/guide/migration/)

Update manifest versions deliberately, preserving its existing exact/range conventions unless there is a specific reason to change them. Use npm installation to regenerate the lock. Do not manually edit resolved lock entries, run `npm audit fix --force`, or hide peer conflicts with bypass flags. Review the diff for unrelated packages, unexpected package sources and dependency classification changes.

Inspect `npm ls` and use `npm explain <package>` for relevant transitive paths. If an upgrade breaks tests/lint/build, identify the selected release's actual API/config change before fixing it. Preserve Part 2's lifecycle assertions; do not weaken them to accommodate a tool migration.

#### 3. Prove reproducibility and assess remaining advisories

Run a clean `npm ci` using the regenerated lock. This checks manifest/lock agreement and installs without updating either. Verify that their hashes remain unchanged after installation. Run the Docker frontend stage with Node 24 too; a local install on a different runtime does not prove container compatibility. [npm clean installation](https://docs.npmjs.com/cli/v11/commands/npm-ci/)

Rerun the audit after resolution. For every remaining advisory, record:

- Package and dependency path, affected range and resolved version.
- Official advisory link, required exposure conditions and applicability here.
- Available fix, attempted remediation and any unresolved reason.
- Whether the affected code is used in development/build or present in the final Python/static image.

Use the full dependency audit; a production-only npm audit would omit the tooling that this finding concerns. A package count is not a count of proven exploits. Confirm the final image's architecture before describing a server advisory as having no production entry point; that disposition does not excuse development exposure. Do not silently suppress an advisory or claim a zero-risk result from static serving. [npm audit guidance](https://docs.npmjs.com/cli/v11/commands/npm-audit/)

### Testing approach

| Check | Execution | Passing evidence |
| --- | --- | --- |
| Release compatibility | Inspect selected-release engines/peers and resolved `npm ls` output. | All direct dependencies have dated selection evidence; no unexplained peer or engine conflicts. |
| Locked installation | Clean `npm ci` locally and in the Node 24 Docker frontend stage. | Both succeed; manifest/lock stay unchanged; the build does not rely on the previous `node_modules`. |
| Unit and coverage tools | Run `npm run test:unit`, then one `npm run test:unit -- --coverage`. | Existing/new lifecycle tests pass; the matching coverage package actually executes and reports the intended source files. |
| Lint and static build | Run `npm run lint` and `npm run build`. | Both pass; `frontend/out` contains the exported site; development rewrites and the FastAPI boundary remain intact. |
| E2E infrastructure | Run Part 1's focused runner checks, especially if Playwright changes. | Consent guard, isolated database, no reuse, argument forwarding and cleanup still work with the selected CLI. |
| Browser behavior | Run safe development E2E and disposable static-container E2E with mocked chat. | Login, CRUD, chat, save recovery/logout ordering and existing pointer movement remain working. |
| Final audit | Repeat the audit and trace every remaining affected path. | New results are recorded; each remaining advisory has a supported disposition and resolution status. |

Preserve the documented Google Fonts build-time network requirement. A font-fetch/network failure must be recorded with its cause; do not invent an unrelated font migration to make this dependency change pass.

### Execution and completion evidence

Record selected versions and commands under Part 3 in `PLAN_V2.md`, including coverage, Node 24 installation/build and the refreshed audit. A remaining fixable relevant advisory means its remediation is still outstanding; a documented exposure assessment must not be presented as a package fix. Reuse valid focused results in Part 6, rerunning only after later changes or unresolved failures justify it.

- [x] Every direct dependency has current stable release and compatibility evidence from implementation time.
- [x] Compatible groups and the lock are updated without forced fixes or peer-conflict bypasses.
- [x] Clean locked installation succeeds locally and in the Node 24 build stage.
- [x] Unit tests, coverage, lint, static build and isolated browser checks pass.
- [x] The final audit and each remaining advisory's applicability/remediation status are recorded.

Local checks, the Node 24 Docker installation/build and all 30 static-container browser tests passed. The user confirmed disposable-resource cleanup; Part 3 is complete. No historical version pin or forced peer resolution was accepted.

---

## Part 4: Backend validation and AI response rules

Prepared on 11 October 2026. Execution update, 12 October: Part 4 complete. All planned application changes and deterministic regressions are implemented. Focused backend checks passed 51 tests, the full non-live suite passed 59 tests and isolated development E2E passed all 30 tests. Fresh Python 3.13.16 Docker verification passed six API checks and all 30 static-container browser tests. The user confirmed removal of the disposable container, volume and tested image. The optional live final-card regression was added but not run; no provider requests were made. See Part 4's execution record in [PLAN_V2.md](PLAN_V2.md) and [Part4_Docker_Verification.md](Part4_Docker_Verification.md). The design below records the implementation approach.

This follows Part 4 of [PLAN_V2.md](PLAN_V2.md) and Batch 4 of [Implementation_Strategy.md](Implementation_Strategy.md), addressing CR-08, CR-10, CR-11 and CR-12 in [Code_Review.md](Code_Review.md).

### Current causes and intended behavior

| Source | Cause | Intended behavior |
| --- | --- | --- |
| `BoardData.check_cards()` | Placement and key/id checks allow a card id to equal a column id, although drag/drop shares their id space. | Reject the collision once in the existing model, covering PUT and AI conversion. |
| `/api/chat` response | The reply policy is only in the prompt; the repository scanner cannot inspect generated responses. | Strip the project's prohibited characters from assistant replies using one shared definition. |
| `SYSTEM_PROMPT` | The blanket empty-card prohibition contradicts deleting the final card. | Preserve unrelated cards while explicitly allowing a legitimate empty board. |
| `get_client()` | Missing configuration raises an uncaught `KeyError`; passing `None` instead would allow the SDK's fallback key. | Reject missing/empty OpenRouter keys before constructing the client and use the existing friendly failure path. |

Retain Pydantic, whole-board JSON, `AIBoard` conversion, Structured Outputs, the model and CoreWeave exclusion. No schema migration, frontend id scheme, Unicode dependency or application-wide startup failure is required.

### Planned file changes

| File | Change |
| --- | --- |
| `backend/app/models.py` | Add disjoint card/column ids to the existing `BoardData` validator. |
| `backend/app/text_policy.py` (new) | Own the current compiled prohibited-character pattern and a small assistant-reply stripping function. |
| `backend/app/main.py` | Strip the assistant reply at the response boundary; retain the existing targeted catch/logging and save ordering. |
| `backend/app/ai.py` | Correct final-card instructions and explicitly validate the OpenRouter key. |
| `backend/tests/test_board.py`, `test_ai.py`, `test_no_emojis.py` | Add focused regressions and import the shared policy into the repository scan. |
| `backend/AGENTS.md`, `docs/DATABASE.md` | Describe the verified rules in Part 6 after they are implemented. |

### Implementation sequence

#### 1. Enforce id separation at the existing validation boundary

Inside `BoardData.check_cards`, reject an intersection between card keys and column ids:

```python
set(self.cards) & {column.id for column in self.columns}
```

Keep the current placement and key/id rules. Because card keys must equal card ids, this covers both representations. `AIBoard.to_board()` already constructs `BoardData`, so it inherits the same rule; do not duplicate it in the routes or require a new prefix convention.

A well-formed colliding PUT should fail with 422 before a database write. An equivalent AI response should fail conversion and enter the existing friendly `board: null` path. Both tests must compare a subsequent GET with the previously stored board, not merely check the error status.

#### 2. Share and enforce the existing reply character policy

Move the exact pattern from `test_no_emojis.py` into `app/text_policy.py`:

```python
r"[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF\uFE0F]"
```

The helper strips matches with `.sub("", text)`. Import the same compiled pattern into the repository scan, retaining its existing file enumeration and allowances. Apply stripping only to the model's `result.reply` before returning `/api/chat`.

Do not sanitize the entire response JSON, stored board, card titles/details, user messages or conversation history. Preserve ordinary punctuation, line breaks and Unicode outside the declared ranges. This implements the existing character-range policy; it is not a new grapheme classification system. A reply made entirely of stripped characters becomes an empty string under the existing reply type; do not fabricate a "Done" claim.

Test prohibited characters with escaped code points in Python source so the regression files themselves obey the repository policy. Keep the friendly error reply plain and verify it still complies.

#### 3. Allow legitimate final-card deletion

Replace the blanket "never return an empty cards list" instruction with guidance to include every card that should remain and never omit cards the user did not ask to delete. Explicitly permit zero cards after deleting the final card while retaining the fixed column ids/order/titles and empty `cardIds` lists.

Leave the existing empty-board model and route behavior intact. A `BoardData` object with empty collections still represents a returned board; do not change the save condition to require a nonempty `board.cards`. Preserve full-board validation, provider requirements and the existing exclusion.

Prepare a one-card board in the temporary test database, return an empty mocked `AIBoard`, then verify response/GET equality. Also cover an ordinary deletion with unrelated cards preserved. Review the actual prompt captured by the fake client. These checks prove the prompt change and conversion/persistence behavior; they do not prove a live model will always preserve user intent.

#### 4. Validate configuration before SDK construction

Use the narrow existing failure contract:

```python
key = os.environ.get("OPENROUTER_API_KEY")
if not key:
    raise ValueError("OPENROUTER_API_KEY is not set")
return OpenAI(base_url=BASE_URL, api_key=key)
```

The installed SDK reads `OPENAI_API_KEY` when given `api_key=None`, so the guard must precede client construction. Check missing and empty values; no credential normalization is needed for this requirement. Pass the verified explicit OpenRouter key and never log either key's value.

The route already catches `ValueError`, logs the identifiable cause and returns its friendly reply with `board: null`. Keep that behavior rather than introducing `except Exception` or blocking app startup. Login and board operations must remain available without AI configuration.

### Testing approach

Use existing temporary-database/TestClient fixtures, fake completions and copied boards. Do not mutate `db.SEED_BOARD`; `AIBoard.from_board()` already deep-copies through serialization.

| Check | Setup | Passing evidence |
| --- | --- | --- |
| Colliding PUT | Create an otherwise valid card whose id equals a column id, place it once in another column and submit it. | 422; subsequent GET equals the prior board. A distinct valid id still succeeds. |
| Colliding AI output | Return the equivalent well-formed but colliding `AIBoard` through the fake model. | Friendly response with `board: null`; stored board is unchanged. |
| Reply policy | Mock representative characters from every declared range and the variation selector, alongside ordinary text. | No pattern matches remain in the assistant response; other text is preserved. Cover board and reply-only responses plus an entirely stripped reply. |
| Allowed user content | Put escaped prohibited characters in card titles/details and request message/history. | Model input, returned card content and stored board retain those values; only assistant reply characters are stripped. |
| Shared scan | Run the repository no-emoji test with its imported pattern. | Existing file exclusions/allowances still work and code/docs contain no literal prohibited characters. |
| Final-card deletion | Store one card, mock its requested deletion to zero cards. | Response and GET have empty `cards`, empty column `cardIds`, and the same fixed columns/order/titles. |
| Ordinary deletion | Delete one requested card in the mocked result, keeping all others. | Retained cards and column placement survive the round trip unchanged. |
| Missing/empty key | Parameterize absent and `""` OpenRouter keys with a dummy `OPENAI_API_KEY` present. Spy on `ai.OpenAI` and fail if it is called. | Helper raises the identifiable `ValueError`; route returns the friendly unchanged-board result; constructor/provider activity is zero. |
| Explicit configured key | Supply dummy keys for both services and inspect constructor arguments without making a request. | The explicit OpenRouter key and correct base URL are used; no fallback key is selected. |
| Non-AI operation | Leave AI configuration absent and exercise login, board GET and valid PUT. | Those workflows succeed independently of chat configuration. |
| Existing failure paths | Retain invalid-board, duplicate-card, provider-error, history-validation and unauthenticated-chat regressions. | Targeted failures still leave saved data unchanged; no broad catch masks unrelated defects. |

For configuration route tests, retain the real `ai.chat`/`get_client` path and intercept only SDK construction. Replacing `ai.chat` with a fake for those cases would bypass the guard being verified.

### Execution and completion evidence

Run focused backend files first, then from `backend/`:

```text
uv run pytest -k "not test_live_"
```

Do not load `.env` for deterministic checks. A live final-card scenario, if deliberately selected later, must be named `test_live_...`, use temporary data and have its provider result recorded separately as passed/failed/skipped. An optional live result cannot replace these mocked regressions.

- [x] Both board input paths reject colliding ids and preserve prior stored data.
- [x] One shared character policy protects assistant replies without changing user/card content.
- [x] The prompt permits final-card deletion and a valid empty board persists with fixed columns.
- [x] Missing/empty OpenRouter configuration fails before client construction, including with a fallback key present.
- [x] Board/auth operations and existing targeted failure paths remain working.
- [x] Non-live test results and optional live status are recorded under Part 4 in `PLAN_V2.md`.

Local implementation, deterministic checks and fresh Linux container integration passed. The user confirmed disposable-resource cleanup; Part 4 is complete. Mocked prompt/persistence checks do not establish live-model compliance; the optional live final-card scenario was not run.

---

## Part 5: Keyboard card movement

Prepared on 11 October 2026. Execution update, 12 October: Part 5 complete. All 85 frontend unit tests, 42 owned-development browser tests and 42 static-container browser tests passed, as did lint, type checking, static build and eight isolation checks. The stock sortable getter failed the adjacent empty-column case; measured overlay/column geometry established the cause before a small board-aware helper and keyboard center collision policy were introduced. Pointer behavior and the existing save/lock guards passed. The user confirmed removal of the disposable container, volume and tested image; see Part 5's record in [PLAN_V2.md](PLAN_V2.md) and [Part5_Docker_Verification.md](Part5_Docker_Verification.md). The design below records the original implementation approach.

This follows Part 5 of [PLAN_V2.md](PLAN_V2.md) and Batch 5 of [Implementation_Strategy.md](Implementation_Strategy.md), addressing CR-09 in [Code_Review.md](Code_Review.md). Part 1 supplies safe browser tests; Part 2 supplies the lock, save queue and gesture guards. Recheck installed dnd-kit APIs after Part 3's update.

### Current causes and intended behavior

`KanbanBoard` supplies only `PointerSensor`, replacing dnd-kit's default sensor set and leaving keyboard movement unavailable. Cards already expose sortable focus/button semantics, but keyboard activation has no registered sensor.

Adding that sensor also exposes an activation issue: `KanbanCard` registers only `setNodeRef`. The installed keyboard sensor rejects bubbled child activation events only when its activator node is registered. Without that registration, Space/Enter on a nested Edit/Delete button can activate drag instead of its normal action.

I would add keyboard movement through the current drop/persistence path, bind activation to the existing card, and verify real layout behavior before considering a custom coordinate getter. Preserve the pointer sensor, collision detection, immutable board model and single final save per completed move.

### Planned file changes

| File | Change |
| --- | --- |
| `frontend/src/components/KanbanBoard.tsx` | Register the keyboard sensor and cancellation handler; reuse Part 2's operation/gesture guards. |
| `frontend/src/components/KanbanCard.tsx` | Register the existing article as activator and preserve nested-control/editing behavior. |
| `frontend/tests/kanban.spec.ts` | Add keyboard-only layout, cancellation, control and persistence regressions. |
| Existing board/card unit tests | Verify cancellation/locking and native control behavior where geometry is unnecessary. |
| A small coordinate helper and focused tests, only if demonstrated necessary | Handle the specific layout case the stock getter fails. |
| `frontend/AGENTS.md` | Describe verified keyboard behavior and any coordinate-helper decision. |

### Implementation sequence

#### 1. Add the installed keyboard API without changing movement semantics

Retain the pointer sensor and register:

```ts
useSensor(KeyboardSensor, {
  coordinateGetter: sortableKeyboardCoordinates,
})
```

Use the installed exports from `@dnd-kit/core` and `@dnd-kit/sortable`. Preserve the normal Space/Enter start/drop and Escape cancellation keys, so the existing library instructions remain accurate. Keep `moveCard()` as the board transformation and Part 2's guarded `update()` as the save entry point. Do not save on each arrow press or introduce a second board state for intermediate drag positions. [dnd-kit keyboard sensor](https://dndkit.com/legacy/api-documentation/sensors/keyboard/), [sortable keyboard setup](https://dndkit.com/legacy/presets/sortable/overview/)

#### 2. Bind activation and cancellation correctly

Obtain `setActivatorNodeRef` from `useSortable` and combine it with `setNodeRef` on the existing card article using the installed `useCombinedRefs` utility. This retains card-level keyboard/pointer activation without adding a new drag handle. Confirm the same API after the package update.

Keep drag attributes/listeners omitted while editing, and disable the sortable hook during editing or a Part 2 operation. Nested buttons keep their own Space/Enter activation; form fields keep text entry and normal submission. Guard the board's drag start/end callbacks too, because disabled hooks alone do not invalidate an event already in flight.

Add `onDragCancel` to clear active-card, overlay and gesture bookkeeping without calling `moveCard()` or enrolling a save. Reuse the lock's gesture invalidation: a drag canceled when chat/logout begins must not commit through a delayed end event after unlocking.

Check focus after drop/cancellation, especially across columns where the card component is recreated. Start with dnd-kit's restoration. If a focused browser regression proves focus is lost, add only a small restoration step targeting the moved card after rendering, so the next keyboard interaction remains possible.

#### 3. Verify the stock coordinate getter against the actual board

The installed getter considers enabled droppable rectangles, including plain columns, filters them by arrow direction and chooses a geometric target. It does not follow `BoardData.columns` as an explicit navigation graph. Empty columns are eligible, but that alone does not prove correct movement through tall columns, different card heights or horizontal overflow.

First test the rendered layout with the stock getter. If a case fails, capture the active/target ids, measured rectangles, viewport/scroll state and expected destination before changing it. Correct activation/disabled-state problems before blaming coordinates.

Only if geometry is the established cause, introduce a small board-aware getter for that demonstrated case. Use existing column/card ids and measured droppable rectangles; keep the existing end/drop transformation and save queue. Document which stock behavior failed and why the replacement resolves it. Do not introduce a new drag library or broader navigation framework.

### Testing approach

Use real isolated Chromium tests for layout and focus; jsdom cannot prove geometric movement. Reach the activation target by keyboard navigation, assert focus, activate, move with arrows, then drop. Keyboard-only cases must not use pointer dragging to complete the move.

| Check | Browser sequence | Passing evidence |
| --- | --- | --- |
| Within-column reorder | Move a card upward/downward in a populated column. | Exact intended `cardIds` order in the final PUT, successful response and the same order after reload. |
| Populated destination | Move into an adjacent populated column and choose a target position. | Correct source removal, destination/order, one final PUT and persisted result. |
| Empty destination | Prepare an empty fixed column in the disposable board and move into it. | Correct membership with no lost/duplicate card; result survives reload. |
| Horizontal overflow | Use a viewport that requires horizontal scrolling and move to an initially offscreen column. | Target becomes usable through keyboard/scroll behavior; correct destination and persisted board. |
| Escape cancellation | Activate, navigate, then press Escape; start another drag afterward. | Overlay/active state clears, board remains unchanged, no PUT and subsequent activation works. |
| Nested controls | Use Space/Enter on Edit/Delete; type spaces in card inputs and newlines in details; submit normally. | Native actions occur without starting a drag; legitimate form/delete saves retain their normal behavior. |
| Operation lock | Hold checkpoint saves and chat/logout separately; attempt keyboard activation/drop in both phases. End an invalidated gesture after unlock. | No board mutation or new PUT; the canceled gesture stays canceled. Controls resume afterward. |
| Focus continuity | Drop across columns and cancel a move. | Focus remains usable for the next keyboard interaction, including a recreated moved card. |
| Pointer regression | Run the existing pointer move test. | Intended destination and persistence remain correct. |

Wait for observable target, focus and scroll changes, plus the specific PUT response. The keyboard sensor has its own scrolling behavior; do not use arbitrary delays or infer completion solely from network idleness. Read the real disposable backend/reload to establish persistence, rather than only observing a drag overlay.

Keep cancellation and lock tests separate from movement tests so a failure has an identifiable cause. If a custom getter becomes necessary, unit-test its meaningful target choices with representative rectangles and retain the browser case that originally failed.

### Execution and completion evidence

Run focused unit checks, the keyboard browser cases through Part 1's safe runner, and the existing pointer suite. Then run full frontend unit tests/lint and verify the critical keyboard cases against the final disposable static-container build in Part 6.

Record layout cases, observed destinations, cancellation/focus results and the stock/custom getter decision under Part 5 in `PLAN_V2.md`.

- [x] Keyboard activation and drop work with the installed APIs and preserve pointer behavior in local browser verification.
- [x] Nested controls/forms retain normal keyboard actions.
- [x] Within-column, populated/empty destinations and horizontal overflow are verified with saved payloads and reload.
- [x] Escape and operation-lock invalidation clear the gesture without saving, including delayed completion.
- [x] Focus remains usable; the coordinate adjustment is justified by a recorded failing case, and built-in focus restoration passed.

Final implementation adds KeyboardSensor with keyboardCoordinates.ts, combines card node/activator refs and retains Part 2's cancellation/gesture guards. The stock getter's shorter 260 x 114 collision overlay selected card-4 beyond a 180 x 888 empty column. The replacement follows adjacent columns/current-card order and measured centers; closestCenter ignores populated wrappers for keyboard collision while closestCorners remains the pointer policy. Geometry unit tests reproduce the failure; Chromium establishes rendered movement, exact payloads/reload, both lock phases and late-drop invalidation. Tests wait for the newly activated drag's measured target because the installed sensor attaches document listeners asynchronously. Four cancellation repetitions passed without sleeps; temporary diagnostic logging was removed.

- [x] Fresh disposable static-container browser verification passes: 42 tests in 27.3 seconds, plus four repetitions each of cancellation/chat/logout drag restarts (12 passed). The Chromium test helper observes actual document keydown listener registration as well as the initial target; target rendering alone did not eliminate the deferred-listener race. No application change or rebuild was needed after the test-only correction.
- [x] User confirms disposable-resource cleanup. The supplied output confirms removal of the Part 5 container, volume and exact tested image; no Docker request was issued afterward. Part 6 retains its separate final integrated build and persistence check.

Sensor registration alone does not complete this part; the rendered layout and persistence must demonstrate the required behavior.

---

## Part 6: Documentation and integrated verification

Prepared on 11 October 2026. Status: proposed implementation and verification; no setup runs, application tests, container changes or live AI checks have been performed for this section.

This follows Part 6 of [PLAN_V2.md](PLAN_V2.md) and Batch 6 of [Implementation_Strategy.md](Implementation_Strategy.md), addressing CR-13 and verifying all 13 findings in [Code_Review.md](Code_Review.md). Preserve [PLAN.md](PLAN.md) as historical MVP design/completion evidence.

### Current causes and intended behavior

The setup guidance omits credentials and backend startup, advertises unsupported assignment/columns, and misattributes database enforcement. Some agent guidance also presents unsafe browser entry points and claims ordinary pytest skips live tests even when a key is inherited.

I would update guidance after behavior settles, then validate a final source snapshot across unit, browser, static-container and setup workflows. A check passed before later source changes is not automatically evidence for the final application. Keep the focused evidence from Parts 1–5 and rerun only the checks affected by subsequent changes or unresolved failures.

### Planned documentation changes

| File | Final content |
| --- | --- |
| Root `README.md` | Minimal Docker start/stop requirements, localhost URL/custom port and `user` / `password`. Remove ownership/assignment claims and avoid implying an Archive column exists by default. Describe the actual fixed, renameable columns and supported card/chat operations. |
| `frontend/README.md` | Backend and frontend commands with working directories, locked frontend install and login credentials. Distinguish development backend port 8000 from isolated E2E port 8001; link to detailed safe testing guidance. |
| `docs/DATABASE.md` | Structural/placement/key/disjoint-id checks belong to Pydantic. Fixed column ids **and order** are compared by route-level `same_columns`. Explain that multiple boards also require board identifiers in reads/writes/routes and UI selection, not merely dropping `UNIQUE user_id`. Keep the existing schema unchanged. |
| `frontend/AGENTS.md` | Actual save acknowledgment/retry, operation lock, editor preflight, expiry/auth behavior, keyboard movement and isolated/default/external test commands. |
| `backend/AGENTS.md` | Implemented id/reply/key rules and non-live default pytest command; deliberate live checks documented separately. |
| `scripts/AGENTS.md` | Loopback publishing, default/custom port and persistent volume behavior; stop preserves data. |
| `CLAUDE.md` | Align lifecycle descriptions and commands: safe npm E2E wrapper/filtering, explicit external reset opt-in and `-k "not test_live_"` for default backend checks. Its current examples would otherwise bypass the new guidance. |
| `docs/FUTUREWORK.md` | Mark the single-tab overwrite problem addressed only after Part 2 evidence passes; retain other-tab/direct-client overwrite and whole-board AI intent limitations. |
| `docs/PLAN_V2.md` | Actual completion/evidence records for each part, final source identity, remaining advisory/platform/live statuses and finding map. |

Keep `Implementation_Strategy.md` as decision rationale and this document as the implementation design. Do not rewrite historical checkboxes or suggest a planning document alone closes a review finding.

### Implementation and verification sequence

#### 1. Reconcile guidance with the implemented source

Compare advertised capabilities with the data model/UI/routes and commands with actual scripts/package entry points. Document fixed columns, whole-board saves, session-cookie auth and local Docker architecture accurately. Keep both READMEs short; place detailed test/recovery explanations in the relevant guidance.

For local development, describe two terminals with explicit directories: uv-managed FastAPI in `backend/` on `127.0.0.1:8000`, and the installed Next.js dev command in `frontend/` on `127.0.0.1:3000`. The dev server requires the backend. If default ports are occupied, use an owned available backend port and matching `BACKEND_URL`; record that the alternate setup does not prove the unavailable default runtime case.

Explain that ordinary tests exclude `test_live_` names regardless of inherited keys. External E2E requires a disposable target and exact opt-in; filtered E2E still enters through the safe npm wrapper. Do not document a test command aimed at the developer's normal app as a harmless check.

#### 2. Validate one final source snapshot

Record the source commit plus any uncommitted implementation snapshot/diff, runtime versions and selected package versions. Use an isolated Git checkout containing the final changes, not an old HEAD that omits them. Alternatively, initialize a copied final source snapshot as its own Git repository: the no-emoji scan uses `git ls-files` and includes untracked source, so a plain folder without Git metadata cannot run that check. Do not copy the live `.git` directory. Exclude developer databases, real `.env`, caches and unrelated working files; use owned test configuration/resources.

Run the integrated checks after focused regressions pass. Preserve command outputs, exit statuses, request/board evidence and environment limitations outside temporary database directories. The final container must be rebuilt from this snapshot, including Parts 4 and 5; an earlier dependency-check image cannot establish final backend/keyboard behavior.

| Check | Execution and evidence |
| --- | --- |
| Backend | From `backend/`, locked uv setup as needed, then `uv run pytest -k "not test_live_"`. Require deterministic route/model/config tests and the repository no-emoji scan; do not load `.env`. |
| Frontend installation | From `frontend/`, clean `npm ci` using the final lock, including Node 24 Docker-stage installation. Record manifest/lock agreement. |
| Frontend tools | `npm run test:unit`, `npm run lint`, `npm run build`; retain Part 3's matching coverage-tool result or rerun if tooling changed. Require the final static export. |
| E2E infrastructure | Part 1's focused runner tests, including rejection/cleanup cases. Require owned data/servers, no reuse and exact external consent semantics. |
| Development browser | Ordinary `npm run test:e2e` through the safe wrapper. Verify normal auth/CRUD/chat plus save ordering, failure/retry, locks and keyboard movement. |
| Static container browser | Build a distinct test image and run an independently named container/test volume, loopback publish, no real `.env` and mocked chat. Use `E2E_BASE_URL` plus `E2E_ALLOW_BOARD_RESET=1`. Verify the exported UI served by FastAPI. |
| Container persistence | Store a sentinel board in the test volume after reset-based tests, replace only the test container and read it before any new reset. Require exact board preservation. |
| Publishing and scripts | Inspect loopback binding/access and available default/custom ports. Parse PowerShell and shell scripts and use harmless Docker stubs for production-name argument checks. |
| Documented setup | Follow the updated development/container instructions in the isolated environment, sign in and perform a supported board change. Verify links/paths and keep unsupported capabilities out of guidance. |
| Dependency audit | Record the final dated audit against the final lock and every remaining advisory disposition from Part 3. |
| Resource preservation | Compare recorded real app/volume identities and independent data sentinels before/after verification; remove only resources created by this verification. |

Use actual PUT responses and board reads for persistence/order evidence. Keep browser chat mocked; where a response returns an AI board, the test fixture must honor backend save-before-response as explained in Part 2. Backend mocks separately verify validation, sanitization and persistence. Neither substitutes for the other's layer.

#### 3. Prove container replacement persistence without resetting the evidence

Give the test image, containers and volume distinct recorded names. Run container E2E first, since its helper intentionally resets the board. Then save a uniquely identifiable board change and record the complete returned board.

Stop/remove the owned first container and create a replacement using the same test-only volume and final image. Wait for health, sign in and GET the board. Compare it with the recorded sentinel **before** running any browser helper that resets data. This proves startup seeding did not overwrite existing data and the volume survives container replacement.

Verify the requested host port and `HostIp: 127.0.0.1`. Exercise 8080 only if free; never remove an existing service to obtain it. Check custom ports with separately owned instances. Do not touch `pm-app`, `pm-data` or the developer's database. Stop owned processes before deleting their directories/volume, and remove only the exact resources recorded for this run.

The real production start/stop scripts manage production names, so use stubs to verify their arguments and a separate instance for live Docker behavior. Following documented setup does not authorize replacing the user's running app. Preserve the existing build-time Google Fonts network requirement and record network/Docker/platform failures with their established cause.

#### 4. Keep optional provider checks separate

The required integration suite remains deterministic. If deliberately selected, live tests cover create, edit, move and final-card deletion against temporary data, use `test_live_` names, and report provider/model/configuration outcomes separately.

Use only deliberate runtime injection of AI configuration for that optional check; never copy secrets into docs or build layers. Record a skipped status if no live check was selected. Passing provider examples do not replace mocked failure regressions or prove the model always changes only requested content.

#### 5. Map every finding to final acceptance evidence

| Finding | Part | Acceptance evidence to record |
| --- | --- | --- |
| CR-01 | 2 | Complete checkpoint/chat lock blocks all edits; AI result cannot overwrite a concurrent accepted UI edit in the supported single-tab flow. |
| CR-02 | 1 | Both script mappings and live test-container binding use loopback; default/custom port behavior retained. |
| CR-03 | 2 | Failed latest save blocks chat; manual retry/later full save recovers retained changes. |
| CR-04 | 2 | Two queued edits persist before explicit logout; failed saves/logout retain the mounted board; expiry does not recurse. |
| CR-05 | 1 | Fresh per-run DB, both servers reject reuse, unauthorized external target receives zero requests, success/failure cleanup preserves development data. |
| CR-06 | 3 | Dated release selection, compatible lock, clean local/Node 24 installs, tools/browser results and final advisory dispositions. |
| CR-07 | 2 | Session-check/login/logout rejection/500 cases show accurate UI; only protected 401 takes expiry, with obsolete responses ignored. |
| CR-08 | 4 | Colliding PUT and AI conversion are rejected and stored data remains unchanged. |
| CR-09 | 5 | Keyboard reorder, populated/empty destinations, scrolling, cancellation, focus and nested controls work and persist. |
| CR-10 | 4 | Shared character policy strips assistant replies while preserving permitted user/card content. |
| CR-11 | 4 | Corrected prompt and mocked final-card deletion retain fixed columns and persist an empty board; optional live status is separate. |
| CR-12 | 4 | Missing/empty key is rejected before client construction with a dummy fallback key present; board/auth remain available. |
| CR-13 | 6 | Source-aligned documentation and successful isolated setup/sign-in; database rule ownership and multi-board limitations are accurate. |

For each row, record the implementing files/change reference and the specific test/result reference. Leave unresolved findings open. A disabled button, settled queue, historical result or unexplained audit count is insufficient evidence.

### Completion and limitations

Required unavailable checks remain unchecked with their reason; distinguish an implemented fix from an unverified platform/runtime case. Native Mac/Linux startup cannot be claimed verified from Windows parsing or shell syntax alone. Optional live checks have explicit status without making them a prerequisite for deterministic completion.

- [x] Final documentation matches implemented capabilities, routes, commands and data rules.
- [x] The final source snapshot passes the required backend/frontend/infrastructure/browser checks.
- [x] The final static image works on loopback and preserves a board across replacement test containers sharing only a test volume.
- [x] All 13 findings have concrete implemented changes and acceptance evidence, or remain explicitly open.
- [x] Remaining advisories, unavailable platforms/checks and optional provider results have accurate status.
- [ ] Test-created resources are cleaned up and the developer's app/data are preserved.
- [x] `PLAN_V2.md` records final outcomes; historical documents are not used to imply new completion.

Retain the accepted limits: other tabs/direct clients can overwrite whole boards, structurally valid AI output does not prove semantic intent preservation, and account/multi-board/offline-font/protocol changes remain future work. These planned sections complete the implementation design for Parts 1–6; they do not implement or certify the remediation.

### Part 6 execution update (12 October 2026)

Documentation and local integration are implemented. PLAN_V2.md records the final-source identity, 59 backend/85 unit/eight infrastructure/42 development-browser passes, lint/types/build, clean install, zero-advisory audit, script stubs and documented alternate-port setup. The default API port is occupied by an unrelated service and remains unavailable; the verified 18086 alternative is documented. Optional live checks are skipped and native Mac/Linux execution is unavailable. Git ownership and probe-URL failures were diagnosed and resolved in verification tooling without application workarounds.

The final static image passed all 42 external browser tests in 27.8 seconds. Read-only inspection confirmed its image, loopback custom port, fresh test-only volume and blank keys. The user replaced the test container on default loopback port 8080 with the same image/volume. The entire five-column/nine-card sentinel board exactly matched before resets, with zero comparison PUTs, and survived reload. Normal resource identities and both local database hashes were unchanged. A separate uncached frontend-stage build passed strict installation on Node 24.21.0/npm 11.19.0 with zero reported vulnerabilities and successful Next static export; final manifests/base digest/source matched. All 13 findings have final acceptance evidence. Exact disposable-resource cleanup remains pending. Follow Part6_Integrated_Verification.md; the user runs Docker lifecycle commands manually. Parts 1-5 and their final application/tests are included in the isolated source. Neither the historical plan nor a previous image is used to claim Part 6 completion.
