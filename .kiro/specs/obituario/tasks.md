# Implementation Plan: Obituario

## Overview

Legend: `[x]` = present on disk and covered by a passing gate. `[ ]` = missing or not verified.
Phase A audit date: 2026-11-29. Evidence: `npm run verify` (167 tests, 81.33 % lines) and `npm run build`, both exit 0.

Phases run in order: A (Core Scaffolding and Pure TypeScript Logic, verified), B (Public GitHub Integration, in progress), C (Candlelit UI), D (MCP Server and IDE Hook), E (Accessibility, README, Deployment). Tasks 1-13 are Phase A, task 14 is Phase B, task 15 is Phase C, task 16 is Phase D and task 17 is Phase E.

## Tasks

- [x] 1. Phase A, A-1 Project Scaffolding
  - [x] 1.1 `package.json` (React 18, Vite 5, TypeScript, Vitest, fast-check, @types/node)
  - [x] 1.2 `tsconfig.json` (strict mode, no project reference)
  - [x] 1.3 `tsconfig.node.json` (typechecked explicitly by `npm run typecheck`)
  - [x] 1.4 `vite.config.ts`
  - [x] 1.5 `vitest.config.ts` with coverage thresholds (80 / 75 / 80 / 80)
  - [x] 1.6 `.gitignore`
  - [x] 1.7 `LICENSE` (MIT)
  - [x] 1.8 `index.html`

- [x] 2. Phase A, A-2 Domain Models and Ports
  - [x] 2.1 `src/core/models.ts`
  - [x] 2.2 `src/core/ports.ts`

- [x] 3. Phase A, A-3 Exclusions
  - [x] 3.1 `src/core/exclusions.ts`
  - [x] 3.2 Tests: `describe('shouldExclude')` in `tests/unit/core.test.ts` (consolidated; no separate `exclusions.test.ts`)

- [x] 4. Phase A, A-4 Scanners
  - [x] 4.1 `nodeScanner`, `pythonScanner`, `goScanner`, `rubyScanner`, `dotnetScanner`, `dockerScanner`, `actionsScanner`, `lambdaScanner`, `aiModelScanner` in `src/core/scanners/`
  - [x] 4.2 `src/core/scanners/index.ts` (`runAllScanners`)
  - [x] 4.3 Per-scanner tests: one `describe` per scanner in `tests/unit/core.test.ts` (consolidated)
  - [x] 4.4 `tests/contracts/scanner.contract.ts` (20 tests; runs because its exact path is in the Vitest `include`)

- [x] 5. Phase A, A-5 Merger
  - [x] 5.1 `src/core/merger.ts`
  - [x] 5.2 Tests: `describe('mergeArtifacts')` in `tests/unit/core.test.ts`, including a fast-check property

- [x] 6. Phase A, A-6 EOL Evaluator
  - [x] 6.1 `src/core/evaluator.ts` (dead / critical / endangered / alive / unknown, `noEolPlanned`, `deadWithUnknownDate`)
  - [x] 6.2 Tests: `describe('evaluateEol')` and `describe('evaluateEol – deadWithUnknownDate')`, including a fast-check property

- [x] 7. Phase A, A-7 EOL Fetcher and provider data
  - [x] 7.1 `src/core/eolFetcher.ts` (endoflife.date, per-product `sourceUrl`, `supportDate`)
  - [x] 7.2 `src/core/aiModelCalendar.ts` (OpenAI, Anthropic, Google; AWS Lambda uses the live dataset)
  - [x] 7.3 Tests: `describe('createEolFetcher')`, `describe('aiModelCalendar – lookupAiModel')`

- [x] 8. Phase A, A-8 Migration Plan Generator
  - [x] 8.1 `src/core/migrationPlan.ts` (EARS)
  - [x] 8.2 Tests: `describe('generateMigrationPlan')`

- [ ] 9. Phase A, A-9 Hook Context
  - [x] 9.1 `src/core/hookContext.ts` and `src/core/hookContextReader.ts`
  - [x] 9.2 Tests: `describe('buildHookContext')`, `describe('readHookFilePath')`
  - [ ] 9.3 `hookContext.ts` trimming fallback branches (lines 52-54, 58-59) are not exercised

- [x] 10. Phase A, A-10 Orchestrator
  - [x] 10.1 `src/core/orchestrator.ts` (`scanRepo`)
  - [x] 10.2 `tests/integration/orchestrator.test.ts` (18 tests, mocked HTTP)

- [ ] 11. Phase A, A-11 Adapters (I/O injection defaults)
  - [x] 11.1 `src/adapters/SystemClock.ts`, `FetchHttpClient.ts`, `NodeFileReader.ts` exist
  - [x] 11.2 Adapter tests: none at the end of Phase A; added in Phase B (`tests/unit/adapters.test.ts`, 100 % lines)

- [ ] 12. Phase A, A-12 Fixtures
  - [x] 12.1 `tests/fixtures/sample-repo/` exists
  - [x] 12.2 `sample-repo` is read by `tests/unit/adapters.test.ts`, `scanTargets.test.ts` and `cli.test.ts` (Phases B and C)
  - [ ] 12.3 `tests/fixtures/eol-responses/` was never created; HTTP stubs are inline in the tests

- [x] 13. Phase A, A-13 Build / Verify scripts
  - [x] 13.1 `dev`, `build`, `preview`, `typecheck`, `test`, `test:watch`, `test:coverage`, `verify`

- [x] 14. Phase B: Public GitHub Integration (green in CI on `709e34b`; browser check closed in Phase C)
  - [x] 14.1 `src/core/githubUrl.ts` (strict URL parsing), tested in `tests/unit/githubUrl.test.ts`
  - [x] 14.2 `src/core/archiveLimits.ts` and `src/core/archivePath.ts` (limits, typed errors, safe paths)
  - [x] 14.3 `src/adapters/ZipFileReader.ts`, tested in `tests/unit/zipFileReader.test.ts`
  - [x] 14.4 `src/adapters/GitHubArchiveLoader.ts`: zipball transport, Node only, because codeload.github.com does not grant browser CORS. Tested in `tests/integration/githubLoader.test.ts`
  - [x] 14.5 Fixture-backed tests for the above, plus adapter and `sample-repo` tests in `tests/unit/adapters.test.ts`
  - [x] 14.6 CI workflow and GitHub Pages workflow (both succeeded on `2e34ef0`)
  - [x] 14.7 Repository https://github.com/Dictadoor/obituario and Pages https://dictadoor.github.io/obituario/ (placeholder page)
  - [x] 14.8 `src/adapters/GitHubTreeLoader.ts`: browser transport (commit SHA, recursive tree, raw files pinned to the SHA, per-entry declared-size cap), tested in `tests/integration/githubTreeLoader.test.ts`; download filter `src/core/scanTargets.ts`, tested in `tests/unit/scanTargets.test.ts`
  - [x] 14.9 CI run `46320470416` and Pages run `46320470395` succeeded on `709e34b`, which contains 14.8
  - [x] 14.10 Real-browser check of the tree transport against GitHub: `scripts/browser-smoke.mjs` in Chrome 158 scanned https://github.com/Dictadoor/obituario at `e445536` (59 files, 38 notices). It found and fixed the gzip Content-Length defect; evidence in `docs/evidence/browser-smoke.json`

- [x] 15. Phase C: Candlelit UI (522 tests, 92.93 % lines; CI, Pages and deployed browser check green on `23c3643`)
  - [x] 15.1 React app shell: `src/app/App.tsx`, `main.tsx`, `types.ts`, `scanService.ts`
  - [x] 15.2 English / Spanish: `src/app/i18n.ts` (key parity enforced by the type and a test), browser-locale detection, stored toggle
  - [x] 15.3 Broadsheet layout: `src/app/styles.css`, `components/Masthead.tsx`, offline system fonts, 320 px checked in a real browser
  - [x] 15.4 Notice cards: `components/Notices.tsx` (status word and glyph, countdown, EOL and support dates, file:line pinned to the commit, source)
  - [x] 15.5 `components/MigrationDialog.tsx` (native modal dialog, safe Markdown renderer `src/app/markdown.tsx`, copy)
  - [x] 15.6 GitHub URL, ZIP and folder inputs: `components/ScanForm.tsx`, `src/app/browserReaders.ts`
  - [x] 15.7 Offline demo: `src/app/demo/` runs the real pipeline over a bundled repository with endoflife.date data recorded on 2026-11-29
  - [x] 15.8 WCAG 2.1 AA colour contrast: `tests/app/contrast.test.ts` checks every text and focus pair in `styles.css`
  - [x] 15.9 CLI `obituario scan <dir|zip|url> [--json]`, exit codes 0/1/2: `src/cli/run.ts`, `tests/unit/cli.test.ts`; run live against `tests/fixtures/sample-repo`
  - [x] 15.10 Core fixes found while building C: supported successor targets (`src/core/successor.ts`), .NET cycle naming, Docker image slugs, scan-target filter and bounded reads in the orchestrator, excluded directories skipped by `NodeFileReader`
  - [x] 15.11 CI run `46329606541` and Pages run `46329606549` succeeded on `23c3643`; browser check against https://dictadoor.github.io/obituario/ passed 15 of 15 (90 files, 38 notices)

- [x] 16. Phase D: MCP Server and IDE Hook (625 tests, 93.91 % lines; CI and Pages green on `a492e91`; `check_eol` run from Kiro chat)
  - [x] 16.1 Stdio MCP server, dependency-free JSON-RPC 2.0: `src/mcp/protocol.ts` (initialize with version negotiation, ping, tools/list, tools/call, newline framing, 4 MiB message cap), entry `src/mcp/server.ts`, built to `dist-cli/mcp/server.js` (`npm run mcp`)
  - [x] 16.2 Tools `scan_repo`, `check_eol`, `check_text` in `src/mcp/tools.ts`, sharing `src/core/lifecycle.ts`, `src/core/textReport.ts` and `src/adapters/openTarget.ts` with the CLI; tested in `tests/unit/mcp.test.ts`; built server passes 11 of 11 stdio checks (`scripts/mcp-smoke.mjs --online`, `docs/evidence/mcp-smoke.json`); offline smoke added to CI
  - [x] 16.3 PostFileSave hook `.kiro/hooks/obituario-on-save.json` (created with Kiro's hook tool) running `obituario hook` (`src/cli/hook.ts`, tested in `tests/unit/hook.test.ts`). Kiro ran it on an agent save of `tests/fixtures/sample-repo/.nvmrc` at 2026-11-30T02:05:58Z (`docs/evidence/hook-runs.jsonl`)
  - [x] 16.4 MCP server registered in Kiro and `check_eol` (nodejs 18) called from Kiro chat on 2026-11-30: DEAD, EOL 2025-04-30, support ended 2023-10-18, migrate to 26 (`docs/evidence/mcp-kiro-chat.md`). Earlier note: writing `.kiro/settings/mcp.json` is blocked for the agent by a Kiro permission rule. The exact config is in `docs/kiro-mcp.json` for the owner to copy; then a tool call from Kiro chat is the evidence
  - [x] 16.5 Hook notice reaches the agent. Diagnosed in Kiro: PostFileSave command-hook output is never forwarded (exit 1/stderr, exit 2/stderr and exit 0/stdout all tried, each run logged with its exit code). Fixed with `--notice-file` plus the companion agent hook `.kiro/hooks/obituario-on-save-notice.json`. Saving `tests/fixtures/sample-repo/.nvmrc` at 2026-11-30T02:40:19Z delivered a HOOK_INSTRUCTION to the agent, which read the notice: `DEAD nodejs 18 … migrate to 26 · tests/fixtures/sample-repo/.nvmrc:1` (`docs/evidence/hook-runs.jsonl`, `docs/evidence/hook-notice-delivered.txt`)
  - [x] 16.6 Fix (Phase B): a ZIP holding only `.github/workflows/ci.yml` returned zero findings because `.github` was stripped as a wrapper. Dot-folder roots are kept; wrapper stripping still works. Regression tests in `tests/unit/zipFileReader.test.ts`; verified on the deployed site
  - [x] 16.7 Feature (Phase C): `?repo=owner/repo` deep link scans on load (`src/app/deepLink.ts`), tested in `tests/app/deepLink.test.ts` and `App.test.tsx`; verified on the deployed site
  - [x] 16.8 Feature (Phase C): Download Markdown in the migration dialog next to Copy as Markdown; both verified in a real browser on the deployed site
  - [x] 16.10 Audit fix: `?repo=owner/repo/tree/<ref>` links keep the requested branch, tag or SHA after a scan (`searchForRepo`, `ref` on the GitHub source). Tests in `tests/app/deepLink.test.ts` and `App.test.tsx`; on the deployed site the SHA link for `e445536` scanned that commit, kept `/tree/<sha>` in the URL, and the reload scanned `e445536` again
  - [x] 16.11 Audit fix: uploaded ZIPs keep their top-level folder unless GitHub generated the archive (git archive commit SHA in the ZIP comment, measured on Download ZIP and the API zipball). Tests for `infra/Dockerfile`, `.github/workflows/ci.yml` and GitHub-wrapped archives in `tests/unit/zipFileReader.test.ts`; on the deployed site `infra/Dockerfile` reports `infra/Dockerfile:1` and a real GitHub archive of `e445536` is unwrapped (38 notices, no `obituario-…/` paths)
  - [x] 16.12 Gates: `npm run verify` 625 of 625 tests, 93.91 % lines; build exit 0; commits `fa38fbf`, `a492e91`; CI run `46345714219` and Pages run `46345714254` green on `a492e91`; deployed browser check 23 of 23
  - [x] 16.9 Gates (previous round): `npm run verify` (20 files, 608 tests, 93.9 % lines) and `npm run build` exit 0; CI run `46343156122` and Pages run `46343155985` green on `8cfe7e4`; browser check on https://dictadoor.github.io/obituario/ 20 of 20

- [x] 17. Phase E: Accessibility, README, Deployment
  - [x] 17.1 README.md with usage and evidence: live app link, local setup, CLI, Kiro MCP setup from `docs/kiro-mcp.json`, how specs, hooks and MCP were used, links to `docs/evidence/`, and the known `git archive` limitation (left out of this release). Commit `5e2b1f0`.
  - [x] 17.2 Deployment verification: `npm run verify` (626 of 626 tests, 93.91 % lines) and `npm run build` exit 0; pushed `ee8056a..472ddf7`; CI run `46349851418` and Pages run `46349851442` green on `472ddf7`; deployed browser check 23 of 23 at 2026-11-30T03:57Z (demo, Copy and Download, workflow-only and `infra/Dockerfile` ZIPs, real GitHub archive, `/tree/e445536…` link before and after reload, `?repo=` deep link, GitHub scan) in `docs/evidence/browser-smoke.json`
  - [x] 17.3 axe-core accessibility checks: `scripts/a11y-check.mjs` (axe-core 4.14.1 in Chrome) on the main screen, scan results and migration dialog at 1280 and 320 px, plus keyboard order, focus rings, dialog focus, Tab containment, Escape and focus return; 22 of 22 on the deployed site at 2026-11-30T03:56Z (`docs/evidence/a11y.json`). Fixed: hidden file inputs highlighted the wrong label on focus (commit `a11c937`, with a regression test)
  - [x] 17.5 QA audit fixes: FROM after `--platform` flags, Node.js tags to the major cycle, `compose.yaml`/`compose.yml`, and ZIP folders stripped only when they end in the commit SHA (ambiguous ones are asked about in the web app). Commits `6005310`, `50bbac7`, `6123e3a`, `67960a2`; `npm run verify` 688 of 688; CI run `46374495850` and Pages run `46374496006` green on `67960a2`; deployed browser check 26 of 26, including docker/getting-started@2fc666a with Node.js 18 at `Dockerfile:8`; accessibility check 28 of 28
  - [x] 17.4 Judge materials: `docs/devpost/story.md` and `docs/devpost/demo-script.md` (about 2:50, opens on the endangered `ubuntu 22.04` notice, shows the countdown, `Dockerfile:6` and the plan, the hook and MCP workflow, and a `/tree/<sha>` link reloaded on the same commit). Commits `2ea5fb3`, `472ddf7`. Video, upload and Devpost submission are left to the team

## Task Dependency Graph

```json
{
  "waves": [
    {
      "id": 0,
      "tasks": [
        "1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8",
        "2.1", "2.2", "3.1", "3.2", "4.1", "4.2", "4.3", "4.4",
        "5.1", "5.2", "6.1", "6.2", "7.1", "7.2", "7.3", "8.1", "8.2",
        "9.1", "9.2", "9.3", "10.1", "10.2", "11.1", "11.2",
        "12.1", "12.2", "12.3", "13.1"
      ]
    },
    {
      "id": 1,
      "tasks": ["14.1", "14.2", "14.3", "14.4", "14.5", "14.6", "14.7"]
    },
    {
      "id": 2,
      "tasks": ["15.1", "15.2", "15.3", "15.4", "15.5", "15.6", "15.7", "15.8", "15.9"]
    },
    {
      "id": 3,
      "tasks": ["16.1", "16.2", "16.3", "16.4"]
    },
    {
      "id": 4,
      "tasks": ["17.1", "17.2", "17.3", "17.4"]
    }
  ]
}
```

## Notes

- Phase A is verified except the items left unchecked above (9.3, 11.2, 12.2, 12.3). Tasks 11.2 and 12.2 are to be completed in Phase B (task 14.5).
- Per-scanner and exclusion tests are consolidated in `tests/unit/core.test.ts`.
- The browser transport (14.4) and the remaining Phase B items stay unchecked until the Phase B verification gate passes. Phases C to E stay unchecked.
