# Part 3: Dependency update evidence

Verified on 12 October 2026 against starting commit `453161c37cfe12a3ab10c10c0c681c92023c4a3c`. Local implementation/checks, the fresh Node 24 Docker installation/build and all 30 static-container browser tests passed. The user confirmed disposable-resource cleanup; Part 3 is complete. See [Part3_Docker_Verification.md](Part3_Docker_Verification.md).

## Selection and compatibility

Registry `latest` tags, exact-release engines, peer dependencies and official migration sources were inspected at execution time. The table covers every original direct dependency and both replacement lint packages. Unchanged entries already match the current stable release of their existing package family. Versions below are resolved versions, not historical recommendations.

| Package | Before | Selected | Compatibility/source |
| --- | --- | --- | --- |
| @dnd-kit/core | 6.3.1 | 6.3.1 | React/DOM >=16.8; [upstream](https://github.com/clauderic/dnd-kit). |
| @dnd-kit/sortable | 10.0.0 | 10.0.0 | core ^6.3.0, React >=16.8; same upstream. |
| @dnd-kit/utilities | 3.2.2 | 3.2.2 | React >=16.8; same upstream. |
| clsx | 2.1.1 | 2.1.1 | Node >=6; [upstream](https://github.com/lukeed/clsx). |
| next | 16.1.6 | 16.4.0 | Node >=20.9; React 19 peers; [upgrade guide](https://nextjs.org/docs/app/guides/upgrading), [16.4 release](https://nextjs.org/blog/next-16-4). |
| react | 19.2.3 | 19.3.0 | Paired with React DOM; [release](https://react.dev/blog/2026/09/09/react-19-3). |
| react-dom | 19.2.3 | 19.3.0 | React ^19.3.0; same release. |
| @playwright/test | 1.64.0 | 1.64.0 | Node >=20; [upstream](https://github.com/microsoft/playwright). |
| @tailwindcss/postcss | 4.1.18 | 4.3.3 | Matched with Tailwind; [release](https://github.com/tailwindlabs/tailwindcss/releases/tag/v4.3.3). |
| @testing-library/jest-dom | 6.9.1 | 7.0.1 | Node >=22, testing-library/dom >=10 <11; Vitest matcher entry point retained; [release](https://github.com/testing-library/jest-dom/releases/tag/v7.0.1). |
| @testing-library/react | 16.3.2 | 16.3.3 | React/DOM/types 18 or 19 and testing-library/dom ^10; [release](https://github.com/testing-library/react-testing-library/releases/tag/v16.3.3). |
| @testing-library/user-event | 14.6.1 | 14.6.7 | Node >=12, testing-library/dom >=7.21.4; [release](https://github.com/testing-library/user-event/releases/tag/v14.6.7). |
| @types/node | 20.19.30 | 26.6.5 | Matches local Node major; no newer-only Node API was introduced; [types upstream](https://github.com/DefinitelyTyped/DefinitelyTyped). |
| @types/react | 19.2.10 | 19.3.0 | Matches React; same types upstream. |
| @types/react-dom | 19.2.3 | 19.3.0 | @types/react ^19.3.0; same types upstream. |
| @vitejs/plugin-react | 5.1.2 | 6.1.2 | Node ^20.19 or >=22.12, Vite ^8; [6.0 migration](https://github.com/vitejs/vite-plugin-react/releases/tag/plugin-react@6.0.0), [selected release](https://github.com/vitejs/vite-plugin-react/releases/tag/plugin-react@6.1.2). |
| @vitest/coverage-v8 | 3.2.4 | 5.0.3 | Requires exact Vitest 5.0.3; [migration guide](https://vitest.dev/guide/migration/). |
| eslint | 9.39.2 | Removed | Latest 10.12.0 cannot satisfy the Next lint plugins' peers; ESLint 9 is EOL; [support policy](https://eslint.org/version-support/). |
| eslint-config-next | 16.1.6 | Removed | Current 16.4.0 still brings incompatible peers and the vulnerable braces chain; native framework rules replace it. |
| jsdom | 27.0.1 | 30.1.2 | Node ^22.22.2 or ^24.15.0 or >=26; [release](https://github.com/jsdom/jsdom/releases/tag/v30.1.2). |
| tailwindcss | 4.1.18 | 4.3.3 | Paired with the PostCSS package; same Tailwind release. |
| typescript | 5.9.3 | 7.0.2 | Node >=16.20; native compiler; [release/migration](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/). |
| vitest | 3.2.4 | 5.0.3 | Node ^22.12 or ^24 or >=26, Vite ^6.4 or ^7 or ^8; matching coverage; [migration guide](https://vitest.dev/guide/migration/). |
| oxlint | New | 1.87.0 | Node ^20.19 or >=22.12; optional tsgolint peer >=7.0.2003; [release](https://github.com/oxc-project/oxc/releases/tag/oxlint_v1.87.0). |
| oxlint-tsgolint | New | 7.0.2004 | Current stable native TypeScript lint helper, satisfying Oxlint's peer; [upstream](https://github.com/oxc-project/tsgolint). |

Transitive Vite moved from 7.3.1 to 8.3.4 through the compatible Vitest/React-plugin peers; no direct Vite dependency or forced override was added. The existing `react()` configuration needs no removed Babel options. See [Vite migration](https://vite.dev/guide/migration).

Local verification used Node 26.3.0 and npm 12.0.2. The retained Docker Node 24 LTS build stage must resolve a patch >=24.15.0, chiefly for jsdom. The manual build uses `--pull`; strict engine checks reject an insufficient patch. [Node 24.15 release](https://nodejs.org/en/blog/release/v24.15.0)

The Next.js 16.4 installed guide `node_modules/next/dist/docs/01-app/03-api-reference/05-config/02-typescript.md` explicitly supports TypeScript 7 through the project-local CLI by default. The successful build performed that check without disabling errors or adding an older TypeScript API package.

## Security priority and lint migration

The user explicitly prioritized updating software for security/safety over adapting to outdated software. Initial all-latest resolution exposed actual conflicts: current eslint-plugin-react/import/jsx-a11y peers exclude ESLint 10, and typescript-eslint 8.71.1 requires TypeScript <6.1. ESLint 9 reached EOL on 6 August 2026. Keeping that major would contradict the stated priority.

The solution replaces ESLint/config-next with current Oxlint and its native TypeScript helper. `.oxlintrc.json` retains the migrated framework, React, hooks, accessibility, import and TypeScript checks. `npm run lint` now fails warnings as well as errors; `npm run typecheck` runs the current compiler. Native implementations avoid restoring the unsupported plugins or using alpha JavaScript plugin integration. [Oxlint built-in plugins](https://oxc.rs/docs/guide/usage/linter/plugins)

The official migration tool converted 80 rule settings, including disabled settings and file overrides. Browser/Node globals are represented with environments rather than over a thousand generated global entries. Generated-output ignores were retained and caches/coverage/test reports added. The six skipped rules were assessed individually:

| Original rule | Replacement/disposition |
| --- | --- |
| react/jsx-uses-react | React 19 uses the automatic JSX transform; no React import is required merely to render JSX. |
| react/jsx-uses-vars | Native no-unused-vars accounts for JSX references. |
| react/no-deprecated | Added type-aware typescript/no-deprecated as an error. It immediately found the four deprecated FormEvent imports; submit handlers now use React SubmitEvent. Untyped APIs cannot acquire deprecation annotations through this check. |
| react-hooks/component-hook-factories | Current upstream hooks checks fold this into static-components, which remains enabled. |
| react-hooks/config | Oxlint uses fixed compiler-analysis options; no configurable React compiler options are used here. |
| react-hooks/gating | Oxlint does not expose compiler gating; the app configures no gating function. |

The native require-render-return rule is currently classified as nursery; it was explicitly included to preserve the original check and verified with an invalid class-component fixture. Parser-specific and override-settings migration warnings were reviewed: native parsing replaces Next's Babel/parser wrapper; React JSX analysis is native, no import-resolution lint rule is active beyond anonymous default exports, and TypeScript/Next build resolve the aliases. Settings were not silently claimed to migrate. [Migration tool](https://github.com/oxc-project/oxlint-migrate), [migration guide](https://oxc.rs/docs/guide/usage/linter/migrate-from-eslint.html)

Nine lint smoke fixtures passed: explicit any, a conditional hook, synchronous setState in an effect, missing JSX key, invalid ARIA attribute, synchronous script, unused variable and missing render return were each rejected with the expected diagnostic; a valid component passed. Evidence: `.cache/part3/lint-smoke.json`. These demonstrate representative safeguards, not identical diagnostics for every future input.

## Installation and configuration

The old lock retained the previous Vitest/Vite/plugin group during initial resolution. An empty-directory npm resolution was used instead of forcing peers. npm 12.0.2 and an isolated 12.2.0 resolver also refused a declared optional Tailwind WASM tarball with EALLOWREMOTE. Registry metadata confirmed that exact tarball is the package's declared optional dependency. No global config or remote/script policy was weakened.

A workspace-local npm 11.21.0 generated the final lock in an empty directory with `--strict-peer-deps --engine-strict`. The complete npm-generated lock was copied into the frontend; no resolved entry was hand-edited. The actual frontend then passed clean `npm ci --strict-peer-deps --engine-strict` using local npm 12.0.2. It installed 158 packages, replacing the previous node_modules. This is a resolver limitation; locked installation worked with the current local npm.

The manifest and lock SHA-256 were identical before and after clean installation and subsequent checks:

```text
package.json      A1198BD62D661F83353E9D3D3E79EFA0B44EB41B436FC5A66C841AD26DE5607B
package-lock.json 1E1C63B2926C709741D2090C8D6A58760DE9E3E60305C7ABD4D531879511FED4
```

Vitest configuration moved to `vitest.config.mts` with an import.meta.url alias to fix Vite's verified ESM/CommonJS configuration warning. Coverage explicitly selects application source and excludes test files/helpers, following the V8 coverage migration; the HTML report includes all 12 application source files, including unexecuted layout/preview code. Existing test setup, jsdom and lifecycle assertions remain intact. [Vitest 4 coverage migration](https://v4.vitest.dev/guide/migration.html)

No next.config.ts, database schema, backend, UI flow or save/auth logic changed. Static builds still export to out; only development rewrites /api to FastAPI. The Docker frontend stage prints Node/npm versions before strict clean installation, and generated caches/coverage are excluded from its context. Next dev added its own managed AGENTS guidance block; it is retained with the new lint guidance.

## Audit disposition

The initial audit reported 27 affected package entries: one low, four moderate, 18 high and four critical. After framework/test upgrades, the initial all-latest candidate still reported five high entries representing one unresolved root advisory:

`eslint-config-next@16.4.0 -> @next/eslint-plugin-next@16.4.0 -> fast-glob -> micromatch -> braces@3.0.3`.

[GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) affects braces <=3.0.3 through deeply nested brace patterns exhausting the stack. At inspection, braces latest was 3.0.3 and no patched release was available. The chain was a development lint dependency, but that exposure assessment was not treated as a fix. npm suggested downgrading the Next lint configuration to 14.2.35; that was not accepted.

Replacing the incompatible lint toolchain removed the entire affected chain from the resolved tree. Final full `npm audit --json` exited 0 with no reported vulnerabilities. `npm ls --all --json` exited 0 without invalid peers; `npm outdated --json` returned an empty object, exit 0. No packages were omitted from the audit and no advisories suppressed. A clean audit concerns the advisories known to that registry on this date; it does not establish absence of all software vulnerabilities.

## Checks and outstanding work

| Check | Result |
| --- | --- |
| Clean local strict npm ci; unchanged hashes | Passed. |
| All resolved peers and current direct versions | Passed. |
| Unit tests | 73 passed, seven files. |
| Matching V8 coverage after final migrations | 73 passed; statements 91.98%, branches 86.03%, functions 93.75%, lines 94.37%. |
| Lint and typecheck | Passed, no warnings/errors. |
| Lint migration smoke fixtures | Nine passed. |
| E2E infrastructure | Eight passed. |
| Isolated development Chromium suite | 30 passed in 42.8 seconds; mocked chat, owned disposable database removed. |
| Static production build | Passed, TypeScript enabled, exported index.html verified. |
| Final full audit | Zero reported vulnerabilities. |
| Repository character-policy check | Passed, including final documentation. |
| git diff --check | Passed. |
| Fresh Node 24 Docker strict install/build | Passed: Node 24.21.0/npm 11.19.0; strict npm ci, Next 16.4.0 TypeScript/static build, image export/load. |
| Disposable static-container browser suite | 30 passed in 18.7 seconds; no skips, failures or flaky tests, mocked chat. |
| Test container/image/volume cleanup | Passed: user supplied successful stop/remove, volume removal and matching image untag/deletion output. |

Evidence is stored in ignored `.cache/part3/` and `frontend/.cache/part3/`: baseline and selected-release metadata, both audits, resolved tree/outdated report, installation hashes, lint migration outputs/fixtures, coverage and browser results. These paths hold generated evidence, not application resources. Docker lifecycle actions remain entirely user-operated; the agent performed only read-only Docker inspection after confirmed test readiness.

The user supplied Docker build-history output and image inspection in log.txt for build `mnix06ljs656jg638iicdlkf7`. The Node stage installed 159 packages and audited 160 with zero reported vulnerabilities; both installation and frontend build steps ran uncached. The loaded test image ID is `sha256:3ce44f9fde9027c295a8f2c1d7c9d52119fceea8110f8b617870d0d9b04368e9`, created on 12 October at 10:05:52 UTC. Backend dependency/application layers were cached; the fresh static export was copied into the runtime image.

The user then started the disposable container and confirmed health. Inspection matched the exact image ID, loopback port 18084 and separate fresh test volume, with empty provider keys. The external Chromium suite passed all 30 tests, including persistence checkpoints, failure/retry, auth expiry and mocked chat. Results and inspection evidence are in `.cache/part3/docker-e2e/`. No normal application resource was used by the suite. All required validation passed; the user confirmed manual cleanup, including deletion of the matching test image ID. No further Docker request was issued after cleanup confirmation.
