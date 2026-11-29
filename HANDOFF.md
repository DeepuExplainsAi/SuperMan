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
E. Remove Orgo/billing/marketing code - **WIP** (typecheck + lint clean at this commit).
Done in E: marketing/pricing/team/signin pages, billing/orgo/admin/me-provision routes, upgrade modals, account tabs, session sign-in modules, `/app/admin`, `orgo.ai` hosts removed from CSP/badge/fallback URLs, `lib/orgo/user-client.ts` is now offline (throws 410 `cloud_removed`), `/api/me` is a static local user.
Still to do in E: `lib/orgo/*` consumers (session/index.ts, provision, agent/server/{remote,terminal,workspace}), plans.ts users (costs, computers modals, docs), orgo scripts/tests (`scripts/{api,account-data,workspace,devbash,qa-*}`), offline-network-guard zero-request proof, `/download` real links (after Part G release), isolate `/root` legacy code. Note: `lib/supabase` + `db/*` are the local PGlite adapter API shape, not cloud; kept on purpose.

## Remaining parts
F. Cross-OS CI verify matrix + docs/INSTALLER_VERIFICATION.md
G. Release workflow (SHA256SUMS), electron-updater, security tests, backup/restore
H. Harden "main window sometimes does not open" (electron/main.ts: 120s ready wait, ports 3000/8642/8644)
I. Final DoD greps + honest tested-vs-configured report; merge PR after all CI green

## Changes to earlier parts
(none yet)
- WIP commit 02f7fe7 deleted `src/lib/voice/guest.ts` by mistake (still imported by voice/http.ts, meetings.ts); restored in the next commit. Lesson: grep for `./name` imports, not only `lib/name`.

## Known issues
- Local VM: 482MB RAM, 2GB disk: builds only in CI. CI: first run's installers were cancelled; mac log showed a hardenedRuntime/entitlements message. Not diagnosed; check latest `gh run list --branch superman-finish`.

## Next step
`gh pr checks 12` for CI status, then continue the E list (start with `getModelKey`/mode-picker and the `/download` page). Commits so far: e437b09 (A,B), e1262a7 (C,D), 67c0144/ce1286d/5e682ce (E WIP).
