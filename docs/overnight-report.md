# Overnight report — Obituario

Date: 2026-11-29, updated 2026-11-30 (UTC)

Phases completed: A [x] B [x] C [x] D [x] E [x] (green locally, in CI, on Pages and in a real browser on `472ddf7`)

## Phase E: accessibility, README, deployment, judging drafts

| Gate | Observed result |
| --- | --- |
| `npm run verify` | Exit 0. 626 of 626 tests. Coverage 93.91 % lines, 91.47 % branches, 95.27 % functions (thresholds unchanged). |
| `npm run build` | Exit 0 with `VITE_BASE=/obituario/`. |
| Accessibility | `scripts/a11y-check.mjs` runs axe-core 4.14.1 in Chrome on the main screen, scan results and migration dialog at 1280 and 320 px, and checks keyboard order, focus rings, dialog focus, Tab containment, Escape and focus return. 22 of 22 on https://dictadoor.github.io/obituario/ at 2026-11-30T03:56Z (`docs/evidence/a11y.json`). Defect found and fixed: each hidden file input sat after its label, so focusing ZIP highlighted Folder and focusing Folder highlighted nothing (`a11c937`, regression test added). Chrome's modal dialog lets Tab reach the browser toolbar; the check fails only if page content behind the dialog gets focus. |
| Commits | `a11c937` fix, `58dd47d` a11y checks, `5e2b1f0` README, `2ea5fb3` Devpost drafts, `472ddf7` SHA-link wording in the drafts. Pushed `ee8056a..472ddf7`. |
| CI and Pages | CI run `46349851418` and Pages run `46349851442` succeeded on `472ddf7`. |
| Deployed browser check | 23 of 23 at 2026-11-30T03:57Z (`docs/evidence/browser-smoke.json`): demo, Copy and Download, workflow-only ZIP, `infra/Dockerfile` ZIP, real GitHub archive, `?repo=Dictadoor/obituario/tree/e445536…` scanned that commit before and after a reload, `?repo=` deep link, live GitHub scan, no codeload, no Authorization header. |
| Judging drafts | `docs/devpost/story.md` and `docs/devpost/demo-script.md`. The story says that only a link with an explicit commit SHA keeps the commit; repository and branch links read the latest commit. The demo reloads a `/tree/<sha>` link. |
| Known limitation (superseded) | A ZIP made locally with `git archive` whose files all share one hyphenated top-level folder lost that folder. Fixed in the QA audit round below. |

## QA audit fixes (before the demo recording)

| Gate | Observed result |
| --- | --- |
| 1. FROM flags | `FROM --platform=$BUILDPLATFORM node:18-alpine AS app-base` now reports Node.js 18. Before the fix the flag was taken as the image and the line was dropped. |
| 2. Node tags | `node:18`, `node:18.20` and `node:18.20.8-alpine` map to cycle `18`. Other images keep major.minor (`python:3.11.9` is 3.11, `ubuntu:22.04` stays 22.04). |
| 3. Compose | `compose.yaml`, `compose.yml`, `compose.<name>.yaml` and `docker-compose*.yml` are read. Values can be quoted or carry a trailing ` # comment`. A tree-loader test shows a GitHub scan downloads and reports them. |
| 4. ZIP folders | The commit comment alone no longer strips a folder. A folder is removed automatically only when its name ends in the comment's SHA (API zipball `owner-repo-<sha7>`, commit download `repo-<sha40>`). Other hyphenated folders (`repo-main/`, `infra-prod/`) make the web app ask. The CLI and MCP keep the folder. A real `git archive --prefix=infra-prod/` ZIP was classified as ambiguous and kept its folder in the CLI. |
| Commits | `6005310` docker, `50bbac7` zip, `6123e3a` browser checks, `67960a2` docs. Three existing ZIP tests changed, each with a CHANGED note: branch-style folders are no longer stripped automatically, and one wrapper fixture now uses the fixture commit's SHA. |
| `npm run verify` | Exit 0. 688 of 688 tests. Coverage 95.04 % lines, 92.38 % branches, 95.95 % functions (thresholds unchanged). `npm run build` exit 0. |
| CI and Pages | CI run `46374495850` and Pages run `46374496006` succeeded on `67960a2`. |
| Deployed browser check | 26 of 26 at 2026-11-30T07:42Z (`docs/evidence/browser-smoke.json`). The three new checks: `?repo=docker/getting-started/tree/2fc666a…` reports nodejs 18 (Deceased, 579 days ago) at `Dockerfile:8`, linked to `blob/2fc666a…/Dockerfile#L8` (`docs/evidence/docker-tutorial-1280.png`); a local git-archive-shaped ZIP asks about `infra-prod/` and "keep" gives `infra-prod/Dockerfile:1`; the real `archive/refs/heads/main.zip` asks about `obituario-main/` and "remove" gives repository paths. |
| Deployed accessibility check | 28 of 28 (`docs/evidence/a11y.json`). New checks: axe on the ZIP folder question at 1280 and 320 px, no horizontal scrolling at 320 px, focus moves to the question, both answers are reachable by Tab with a visible ring, and Enter answers it. |

## Phase D: MCP server and save hook

| Gate | Observed result |
| --- | --- |
| `npm run verify` | Exit 0. 19 test files, 570 of 570 tests; every new test passed on its first run. Coverage 93.77 % lines, 91.49 % branches, 95.53 % functions (thresholds unchanged). New files: `mcp/tools.ts` 100 % lines, `mcp/protocol.ts` 98.24 %, `cli/hook.ts` 98.01 %, `core/lifecycle.ts` 100 %. |
| `npm run build` | Exit 0; `dist-cli/mcp/server.js` and `dist-cli/cli/obituario.js` built. |
| MCP over real stdio | `node scripts/mcp-smoke.mjs --online` spawned the built server: 11 of 11 checks. Negotiated `2025-06-18`; listed `scan_repo`, `check_eol`, `check_text`; `check_text` found `text-davinci-003` offline; live `check_eol aws-lambda nodejs18.x` returned support 2025-09-01, EOL 2027-08-31 and the AWS policy URL; live `scan_repo tests/fixtures/sample-repo` worked; bad input is `isError`, unknown tool -32602, unknown method -32601; stdout carried only JSON-RPC and the process exited 0 on stdin close. Transcript: `docs/evidence/mcp-smoke.json`. |
| Hook command | A piped save event for `tests/fixtures/sample-repo/Dockerfile` exited 1 with `DEAD nodejs 18 · … · migrate to 26` and `Hook context: {"dead":1,…}`; a save of `src/core/models.ts` exited 0 silently. |
| Hook delivery (follow-up) | Kiro does not forward PostFileSave command-hook output to the agent; exit 1/stderr, exit 2/stderr and exit 0/stdout were each tried in Kiro and logged. Fixed with a notice file plus a companion PostFileSave agent hook. Saving `tests/fixtures/sample-repo/.nvmrc` at 2026-11-30T02:40:19Z put the Node.js 18 warning in the agent's context (`docs/evidence/hook-notice-delivered.txt`). |
| Fixes before Phase E | ZIP with only `.github/workflows/ci.yml` now keeps its path (it returned zero findings); `?repo=owner/repo` deep link; Download Markdown in the plan dialog. `npm run verify` 20 files, 608 tests, 93.9 % lines; build exit 0; commits `a8da7a1`, `0e3a76d`, `8cfe7e4`; CI run `46343156122` and Pages run `46343155985` green. Deployed browser check 20 of 20: the workflow-only ZIP finds `ubuntu 22.04` at `.github/workflows/ci.yml:5`; `?repo=Dictadoor/obituario` scanned commit `8cfe7e4` (106 files) with no click; Download saved `obituario-nodejs-18.md` with the same Markdown as Copy (the Windows clipboard reads back CRLF, 326 vs 320 characters; equal after normalising). |
| MCP from Kiro chat | After the owner added `.kiro/settings/mcp.json`, the agent called `obituario::check_eol` with nodejs 18: `DEAD nodejs 18 · end of life 2025-04-30 (579 days ago) · support ended 2023-10-18 · migrate to 26`, source endoflife.date, with the EARS plan (`docs/evidence/mcp-kiro-chat.md`). Phase D is complete. |
| Audit fixes | (1) `?repo=…/tree/<ref>` links now keep the ref; they used to drop it, so a reload scanned the default branch. (2) Uploaded ZIPs keep their top-level folder unless GitHub made the archive (commit SHA in the ZIP comment, measured); `infra/Dockerfile` used to report `Dockerfile:1`. `npm run verify` 625 of 625 tests, 93.91 % lines; build exit 0; commits `fa38fbf`, `a492e91`; CI run `46345714219` and Pages run `46345714254` green. Deployed browser check 23 of 23: the SHA link for `e445536` scanned that commit before and after a reload with `/tree/<sha>` kept in the URL; `infra/Dockerfile` reports `infra/Dockerfile:1`; a real GitHub archive of `e445536` is unwrapped (38 notices, the same count as the tree transport for that commit). |
| Hook in Kiro | Created with Kiro's hook tool as `.kiro/hooks/obituario-on-save.json` (PostFileSave, matcher limited to declaration files). Kiro ran it in this session on the agent's save of `tests/fixtures/sample-repo/.nvmrc`; the log line is in `docs/evidence/hook-runs.jsonl`. The hook's stderr notice did not appear in the agent's tool result, so delivery to the agent is not yet shown. |
| CI and Pages | Pushed `c538f17..8fb377d` (`e383f21` refactor, `7be80eb` MCP server, `be547c9` hook, `8fb377d` docs). CI run `46338962001` (now includes the offline MCP stdio smoke) and Pages run `46338961991` succeeded on `8fb377d`. |
| MCP in Kiro | Not registered. Kiro's permission rules block the agent from writing `.kiro/settings/mcp.json`; the config to copy is `docs/kiro-mcp.json`. |

Design notes: the MCP server is a small JSON-RPC 2.0 implementation with no new dependencies. All three tools are read-only and return text plus `structuredContent`; failures are `isError` results with fixed messages that never echo URLs, tokens or file contents. The hook exits 1 only when the saved file declares something dead or critical (Kiro passes stderr to the agent); any failure exits 0 so a network problem never blocks the agent. `check_eol`, the hook and the scanner share one lookup (`src/core/lifecycle.ts`).

## Phase C: candlelit UI and CLI

| Gate | Observed result |
| --- | --- |
| `npm run typecheck` | Exit 0 (`tsconfig.json`, `tsconfig.node.json`). |
| `npm run verify` | Exit 0. 17 test files, 522 of 522 tests. Coverage, now also measuring `src/app` and `src/cli`: 92.93 % lines and statements, 91.03 % branches, 95.78 % functions (thresholds unchanged at 80 / 75 / 80 / 80). |
| `npm run build` with `VITE_BASE=/obituario/` | Exit 0. 209.15 kB JS, 6.97 kB CSS, plus the CLI compiled to `dist-cli/`. |
| Built CLI, live | `node dist-cli/cli/obituario.js scan tests/fixtures/sample-repo` against live endoflife.date: 11 declarations (6 deceased, 3 endangered, 2 unknown), successors Node 26, Go 1.27, Ruby 4.0, .NET 10, Ubuntu 26.04, `nodejs24.x`, Python 3.15; exit code 1. |
| Real browser | Chrome 158 via `scripts/browser-smoke.mjs` on the served build: 15 of 15 checks (`docs/evidence/browser-smoke.json`, screenshots in `docs/evidence/`). Demo renders 13 notices; plan names Node 26 and never `18.20.8`; Escape closes the dialog; Spanish by toggle and by browser locale; no horizontal scroll at 320 px; live scan of https://github.com/Dictadoor/obituario at `e445536`: 59 files, 38 notices, hosts `api.github.com` 3, `raw.githubusercontent.com` 59, `endoflife.date` 25, never codeload, no Authorization header. |

What shipped: the React broadsheet (masthead, intake for GitHub URL, ZIP and folder, live status, notice cards with countdowns, EOL and support dates, file:line linked to GitHub at the scanned commit, citations, and a native modal migration dialog), English and Spanish with locale detection and a stored toggle, an offline demo that runs the real pipeline over a bundled repository with endoflife.date data recorded on 2026-11-29, an automated WCAG AA contrast audit of the palette, and the CLI `obituario scan <dir|zip|url> [--json]` with exit codes 0/1/2.

Core defects found while building C and fixed (details in `docs/BLOCKERS.md`): gzip Content-Length broke the browser transport on small files (found only by the real browser); migration plans named the last patch of the retired cycle instead of a supported successor; .NET cycles used `8.0`, which endoflife.date does not know; Docker `node` and `postgres` were not mapped to endoflife.date slugs; the orchestrator read every file at once. Tests that encoded the old behaviour were updated with their reasons written next to them.

Browser CORS, measured with an `Origin` header: endoflife.date, `api.github.com` trees and `raw.githubusercontent.com` at a full SHA all answer `Access-Control-Allow-Origin: *`.

Published: commits `1d87411` (core fixes), `0c0d026` (gzip cap fix), `2fe34ed` (UI), `4d1ed1b` (CLI), `23c3643` (browser check and evidence), pushed as `e445536..23c3643`. CI run `46329606541` and Pages run `46329606549` succeeded on `23c3643`. The browser check against the deployed https://dictadoor.github.io/obituario/ passed 15 of 15: the live app scanned its own repository at `23c3643` (90 files, 38 notices, about 8 s; hosts `api.github.com` 3, `raw.githubusercontent.com` 90, `endoflife.date` 25, `dictadoor.github.io` 3). `docs/evidence/` holds that run.

## First publication (origin/main was `2e34ef0`; see the CORS fix section for the current head)

| Item | Evidence |
| --- | --- |
| Repository | https://github.com/Dictadoor/obituario (public). Created by `gh repo create` after `gh auth status` succeeded for account `Dictadoor` (scopes `gist`, `read:org`, `repo`, `workflow`). |
| Phase A baseline | Commits `e680b9b`, `b2d3047`, `cab777c`, `648c3d1`. Verified before commit: `npm run verify` 167 of 167 tests, 81.33 % lines; `npm run build` exit 0. |
| Initial Phase B | Commits `dc411e1` (GitHub URL parsing, archive limits), `f06e027` (ZIP reader, zipball loader), `cab4b58` (tests), `2e34ef0` (CI and Pages workflows). Local gate at `2e34ef0`: 7 test files, 263 of 263 tests, coverage 88.8 % lines, 85.63 % branches, 96.92 % functions; build with `VITE_BASE=/obituario/` exit 0. |
| CI | Run `46308675981` on `2e34ef0`: success. Confirmed independently by the owner. |
| Pages deploy | Run `46308675945` on `2e34ef0`: success. Pages enabled with `build_type=workflow`. |
| Pages site | https://dictadoor.github.io/obituario/ answered HTTP 200 and references `/obituario/assets/index-CXp7zLus.js`. It serves only the Phase A placeholder page; no scanning UI exists yet. Confirmed independently by the owner. |

## Browser CORS finding (measured, not assumed)

- `api.github.com/repos/{o}/{r}/zipball`: `302 Found`, `Access-Control-Allow-Origin: *`, exposes `X-RateLimit-*` (measured in Kiro).
- Redirect target `codeload.github.com/...`: `200`, `Access-Control-Allow-Origin: https://render.githubusercontent.com` (measured by the owner; the Kiro attempt stopped at an approval prompt).
- Consequence: the published zipball loader cannot work from a browser on our origin. It stays the Node transport (CLI, MCP, tests). The published commit's code comment claiming browser support was wrong.

## The CORS fix: verified locally and in CI

Local gate: `npm run verify` exit 0, 9 test files, 346 of 346 tests, coverage 90.35 % statements and lines, 87.81 % branches, 97.56 % functions; `npm run build` with `VITE_BASE=/obituario/` exit 0. Every new test passed on its first run.

Published: `20f8069` (shared helpers, zipball marked Node-only), `32dc595` (tree transport and tests), `709e34b` (docs), pushed as `2e34ef0..709e34b`. CI run `46320470416` and Pages run `46320470395` both succeeded on `709e34b`. The Pages HTTP status was not re-fetched for this head; the site still serves only the placeholder.

Still unverified: a real browser run of the tree transport, and the CORS headers of the commits, trees and raw endpoints. Both need the Phase C UI.

- `src/adapters/GitHubTreeLoader.ts`: browser transport. Resolves the ref to an immutable commit SHA, reads the recursive tree from `api.github.com`, rejects `truncated: true`, and downloads only scannable files from `raw.githubusercontent.com` pinned to that SHA. It never contacts codeload and uses no proxy. Credentials are omitted. Concurrency is bounded (default 6, clamped 1..16, non-finite falls back to 6). Each request has its own timeout. Errors are typed.
- Per-file bound, corrected in review: each raw body is capped at its tree-declared size while it is read, and rejected at the first chunk past it. The first draft capped raw reads at `maxFileBytes` and summed the total only after storing every file.
- `src/adapters/githubHttp.ts`, `src/core/archivePath.ts`: shared helpers moved out of the zipball loader and ZIP reader, with no behaviour change intended.
- `src/core/scanTargets.ts`: download filter so the browser does not fetch files no scanner reads.
- New tests: `tests/integration/githubTreeLoader.test.ts`, `tests/unit/scanTargets.test.ts`.
- Not measured: CORS headers of `api.github.com` commits/trees and of `raw.githubusercontent.com`. No real browser run has been done.

## What Kiro built

Kiro IDE authored the specs, steering, scaffold, lifecycle core, scanners, adapters, provider data, fixtures, all tests, the CI and Pages workflows, both loaders, the Phase C UI, the CLI and the browser smoke script. The sibling **Obituarios** is a separate earlier prototype; its repository, commits and CI do not verify this workspace and were not touched.

## Defects found by running the gates

- `actionsScanner` missed `- uses:` YAML steps. Fixed.
- Duplicated `orchestrator.test.ts`, whose cleanup dropped the AWS source-URL assertion. Restored, now stricter.
- `tsconfig.node.json` lacked `skipLibCheck`; three unused imports.
- Zipball loader assumed browser CORS that codeload does not grant. Fix is local only (above).
- Tree loader first draft did not bound raw bytes per entry while reading. Fixed locally (above).

## Open items

- `hookContext.ts` branch coverage 50 %.
- `npm audit`: 10 dev-dependency vulnerabilities, not triaged.
- GitHub Action pins are still looked up on endoflife.date, which answers 404 (shown as unknown).
- The CLI and MCP `scan_repo` keep an ambiguous ZIP top-level folder (for example a GitHub branch download); only the web app asks.

## Next

Team: record the demo video from `docs/devpost/demo-script.md`, upload it, and submit `docs/devpost/story.md` on Devpost.
