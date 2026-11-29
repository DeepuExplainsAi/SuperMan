# HANDOFF

## Goal / stack
Finish SuperMan (fork of OpenMan, `DeepuExplainsAi/SuperMan`) as a local-first Electron desktop app per `SUPERMAN_MASTER_PROMPT.md`. Next.js 16, Electron 42, electron-builder, PGlite, local agent server (127.0.0.1:8642). PR: #12 (branch `superman-finish`).
Rules: no `export const dynamic|revalidate|fetchCache|runtime` (use `await connection()`); keep seal/open, safeFetch, logEvent; brand strings only via `src/config/brand.ts`.

## Completed parts
- A. Attachment path fix (`isUploadPath`, `scripts/attachments-test.mjs`) - tested only in CI pending
- B. Rename OpenMan -> SuperMan with legacy env/data migration (`src/lib/local/legacy-migration.ts`)
- C. Subscription CLI providers: `src/lib/local/providers/{cli,cli-parsers,...}.ts`, `/api/local/providers/cli`, Settings UI; `scripts/cli-providers-test.mjs` passes locally (fake CLIs)
- D. Live model lists: `providers/models-live.ts`, `/api/local/models` POST; `scripts/models-live-test.mjs` passes locally (mock servers)

## Current part
E. Remove Orgo/billing/marketing code - **WIP**. Deleted: marketing pages/components, /api/billing, /api/me/orgo, /api/auth/orgo, /api/tasks/model-key, upgrade/team modals, Account/SignInSecurity/UsageBilling tabs, lib/billing. Typecheck + eslint --max-warnings 0 are clean locally (`npx tsc --noEmit -p .`; node_modules installed with `--ignore-scripts`, swap at /tmp/swapf, npm cache /tmp/npmc).
Still to do in E: lib/orgo (plans.ts used by cloud.ts, costs.ts, setup-gate, computers modals, docs), orgo.ai strings, `getModelKey` in `src/lib/agent/client.ts` + mode-picker, `/download` page real installers, tests referencing Orgo, offline guard for orgo.ai/supabase.co.

## Remaining parts
F. Cross-OS CI verify matrix + docs/INSTALLER_VERIFICATION.md
G. Release workflow (SHA256SUMS), electron-updater, security tests, backup/restore
H. Harden "main window sometimes does not open" (electron/main.ts: 120s ready wait, ports 3000/8642/8644)
I. Final DoD greps + honest tested-vs-configured report; merge PR after all CI green

## Changes to earlier parts
(none yet)

## Known issues
- Local VM: 482MB RAM, 2GB disk: builds only in CI. First CI run on PR failed/cancelled on mac ad-hoc signing hardenedRuntime entitlements message (check `gh run view` logs).

## Next step
`cd ~/SuperMan && npx tsc --noEmit -p .` and fix the dangling imports from Part E deletions; then continue the E list; commit+push each step.
