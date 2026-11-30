# Obituario – Blockers

**Last updated**: 2026-11-30 (UTC)
**Phase**: E (accessibility, README, deployment, judging drafts)

## Current state (Phase E)

No blockers. After the QA audit fixes: CI run `46374495850` and Pages run `46374496006` green on `67960a2`; deployed browser check 26 of 26 and accessibility check 28 of 28 (`docs/evidence/browser-smoke.json`, `docs/evidence/a11y.json`).

| ID | Item | State |
|----|------|-------|
| E1 | `git push origin main` blocked by a Kiro rule on the first attempt | Resolved: the owner approved the push on request. |
| E2 | Local `git archive` ZIP with one hyphenated top-level folder loses that folder | Resolved in `50bbac7`. A folder is stripped automatically only when it ends in the commit SHA; otherwise the web app asks, and the CLI and MCP keep it. Deployed check: `infra-prod/Dockerfile:1`. |
| E4 | QA audit: FROM flags, Node tag cycles, Compose filenames | Resolved in `6005310`. Deployed check: docker/getting-started@2fc666a reports Node.js 18 at `Dockerfile:8`. |
| E3 | Video recording, upload, Devpost submission | Left to the team. |

## Current state (Phase D)

| ID | Blocker | State |
|----|---------|-------|
| D1 | MCP server not registered in Kiro | Resolved 2026-11-30: the owner added `.kiro/settings/mcp.json` and `check_eol` for nodejs 18 ran from Kiro chat (`docs/evidence/mcp-kiro-chat.md`). Earlier note: open, the one remaining manual step (checked again after the audit fixes on 2026-11-30: `.kiro/settings/mcp.json` does not exist and no Obituario MCP tool is available to the agent, so `check_eol` could not be called from Kiro chat). Writing `.kiro/settings/mcp.json` was blocked by a Kiro permission rule ("deny fs_write matching … .kiro/settings/ …", source kiro-scope). Not bypassed. The config is in `docs/kiro-mcp.json`. It uses `node dist-cli/mcp/server.js`; the Kiro docs do not say which directory relative `args` resolve against, so if the server fails to start, replace the path with the absolute path to `dist-cli/mcp/server.js`. |
| D2 | Hook notice delivery to the agent | Resolved. Kiro never forwarded the PostFileSave command hook's output: exit 1 + stderr, exit 2 + stderr and exit 0 + stdout were each run in Kiro (logged with exit code and stream), and nothing reached the agent. A PostFileSave agent hook's prompt does arrive. The command hook now writes `.kiro/logs/obituario-notice.txt`, and `.kiro/hooks/obituario-on-save-notice.json` tells the agent to read it. Saving `.nvmrc` at 02:40:19Z delivered the Node.js 18 warning to the agent. |
| D3 | Hook depends on a local build | By design. The hook runs `node dist-cli/cli/obituario.js`; `dist-cli/` is not committed, so run `npm run build:cli` after cloning. Without it the hook fails and Kiro reports the error. |

Phase C remains green locally, in CI (run `46329606541`), on Pages (run `46329606549`) and in a real browser against the deployed https://dictadoor.github.io/obituario/ (15 of 15 checks), all on `23c3643`.

## Closed in Phase C

| ID | Item | Evidence |
|----|------|----------|
| B6 | No real-browser run of the tree transport | Closed. `scripts/browser-smoke.mjs` drove Chrome 158 (playwright-core, no browser download) against the production build served on localhost, a real cross-origin page. It scanned https://github.com/Dictadoor/obituario at `e445536`: 59 files, 38 notices, about 7.5 s. Hosts: `api.github.com` 3, `raw.githubusercontent.com` 59, `endoflife.date` 25, never `codeload.github.com`, no Authorization header. 15 of 15 checks pass (`docs/evidence/browser-smoke.json`). |
| B7 | Browser CORS of the endpoints the app uses | Measured with an `Origin` header: endoflife.date `/api/nodejs/18.json` 200 with `Access-Control-Allow-Origin: *`; `api.github.com` git/trees 200 with `*`; `raw.githubusercontent.com` at a full SHA 200 with `*`. |

## Defects found while building Phase C, all fixed

1. **gzip Content-Length (found by the real browser, attempt 1 of 3).** The first browser scan failed after 43 raw downloads with `archive-too-large`. Measured: the 8-byte `tests/fixtures/sample-repo/.nvmrc` arrives with `Content-Encoding: gzip` and `Content-Length: 28`. The Phase B per-file cap compared Content-Length (encoded size) with the tree-declared decoded size. The early check is now off for raw files, and the cap is enforced on decoded bytes while streaming. The Phase B test that asserted the early rejection was replaced, with the reason in the file, by a test of the measured case plus a test that oversize decoded content is still rejected.
2. **Missing favicon** caused a console 404 in the demo. An inline SVG favicon was added.
3. **Browser check precision (attempt 3).** The remaining console 404s were all endoflife.date answers for GitHub Action pins (`actions/checkout`, `actions/setup-node`, `actions/configure-pages`, `actions/upload-pages-artifact`, `actions/deploy-pages`), which endoflife.date does not track. The script now attributes every HTTP error to its host and fails on anything else.
4. **Migration targets (owner requirement from Phase A, previously only documented).** Plans named endoflife.date `latest`, the newest patch of the declared cycle, for example "upgrade to 18.20.8" for dead Node 18. `src/core/successor.ts` now picks a still-supported newer cycle from the product's cycle list, preferring LTS, and keeps AWS Lambda in the same language family with its AWS deprecation date respected. The test "uses latestRelease when provided" asserted the old behaviour and was replaced, with the reason in the file.
5. **.NET cycle naming.** `/api/dotnet/8.0.json` is 404; endoflife.date uses `8`. .NET 5+ now maps to the major version; .NET Core keeps `3.1`. Expected values `8.0` and `7.0` were updated in 9 assertions, each file noting why.
6. **Docker image slugs (owner requirement from Phase A, not done then).** `node` maps to `nodejs`, `postgres` to `postgresql`, `golang` to `go`, `mongo` to `mongodb`. Two assertions were updated.
7. **Reading policy.** The orchestrator opened every non-excluded file at once. It now opens only scan targets, with at most 16 reads in flight, and `NodeFileReader` no longer walks into excluded directories.
8. **Duplicate accessible names.** The same runtime can appear twice (Node 18 as runtime and as base image). Each notice and plan button now includes its kind.

No test failed three times. No threshold was changed. Coverage now also measures `src/app` and `src/cli`.

## Open, not blocking

| Item | Detail |
|------|--------|
| GitHub Actions pins | Still sent to endoflife.date, which always answers 404. Harmless (shown as unknown), but wasted requests. |
| Lambda status | Status follows endoflife.date `eol` (the AWS block-update date). The AWS deprecation date is shown separately as "Active support ended". |
| `npm audit` | 10 dev-dependency vulnerabilities, not triaged. |
| `hookContext.ts` | 50 % branch coverage. |
