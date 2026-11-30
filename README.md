# Obituario

**A candlelit broadsheet of premonitions for your dependencies.**

Obituario reads a repository and prints an obituary for every runtime, base image, CI runner and AI model it depends on. Each finding shows whether it is dead, critical, endangered, alive or unknown, a countdown to its end of life, the exact `file:line` where it is declared, the source of the date, and a migration plan written as EARS requirements that names a version that is still supported.

**Live app:** https://dictadoor.github.io/obituario/
Try it on this repository: https://dictadoor.github.io/obituario/?repo=Dictadoor/obituario

Built with Kiro for the Kiroween 2026 Costume Contest. MIT licensed.

![The migration plan dialog for Node.js 18, over the broadsheet of findings](docs/evidence/demo-dialog-1280.png)

## What it reads

| Ecosystem | Declarations |
| --- | --- |
| Node.js | `.nvmrc`, `.node-version`, `package.json` `engines.node` |
| Python | `.python-version`, `Pipfile`, `pyproject.toml` `requires-python`, `runtime.txt` |
| Go | `go.mod` `go` directive |
| Ruby | `.ruby-version`, `Gemfile` `ruby` |
| .NET | `*.csproj` and `Directory.Build.props` target frameworks, `global.json` SDK |
| Containers | `FROM` in `Dockerfile*`, including `FROM --platform=… image`; `image:` in `compose.yaml`, `compose.yml`, `compose.*.yaml` and `docker-compose*.yml`, quoted or with a trailing comment. Node.js image tags map to the major cycle (`node:18.20.8-alpine` is Node.js 18) |
| GitHub Actions | `runs-on` runner labels and `uses:` action pins in `.github/workflows/` |
| AWS Lambda | Runtimes in SAM `template.yaml`, Serverless `serverless.yml`, CDK TypeScript and Terraform |
| AI models | OpenAI, Anthropic and Google Gemini model IDs in source and config files |

Lockfiles, `node_modules`, `vendor`, build output, minified, binary and files over 1 MB are skipped.

## Where the dates come from

Dates come only from [endoflife.date](https://endoflife.date) and, for AI models, from the providers' own deprecation pages (cited in `src/core/aiModelCalendar.ts`). AWS Lambda findings cite the [AWS runtime support policy](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html) and keep the AWS deprecation date separate from the end-of-life date. When no data exists, the finding says **unknown**; nothing is estimated.

| Status | Meaning |
| --- | --- |
| Deceased | End of life has passed |
| Critical | 90 days or fewer remain |
| Endangered | 365 days or fewer remain |
| Alive | More than 365 days remain, or no end of life is announced |
| Unknown | No lifecycle data was found |

The migration target is a newer cycle of the same product that is still supported today, preferring LTS releases. For Lambda it stays in the same language family. It is never the last patch of the retired cycle.

## Using the web app

- **GitHub:** paste a public repository URL, optionally with `/tree/<branch, tag or SHA>`. Files are read from GitHub at one fixed commit, with no token. Each `file:line` links to that commit.
- **Shareable links:** after a GitHub scan the address becomes `?repo=owner/repo` or `?repo=owner/repo/tree/<ref>`. Opening it scans the same ref again.
- **ZIP or folder:** read inside your browser. Nothing is uploaded.
- **Demo edition:** works offline, with lifecycle data recorded from endoflife.date on 2026-11-29.
- **Migration plans:** Copy as Markdown or Download Markdown (`obituario-<product>-<cycle>.md`).
- English and Spanish, detected from the browser, with a toggle.

## Local setup

Requires Node.js 20 or later (CI uses Node.js 22).

```sh
git clone https://github.com/Dictadoor/obituario.git
cd obituario
npm ci
npm run dev          # web app on http://localhost:5173
npm run verify       # typecheck and all tests with the coverage gate
npm run build        # web app to dist/, CLI and MCP server to dist-cli/
```

The Kiro hook and the MCP server run from `dist-cli/`, so run `npm run build` (or `npm run build:cli`) once after cloning.

## CLI

```sh
node dist-cli/cli/obituario.js scan <directory | archive.zip | https://github.com/owner/repo[/tree/<ref>]> [--json]
```

Example:

```sh
node dist-cli/cli/obituario.js scan tests/fixtures/sample-repo
```

```
DEAD       nodejs 18 · end of life 2025-04-30 (579 days ago) · support ended 2023-10-18 · migrate to 26
           .nvmrc:1
           https://endoflife.date/nodejs
```

Exit codes: `0` when nothing is dead or critical, `1` when something is (useful in CI), `2` for a usage error or an unreadable target.

## Kiro MCP setup

Obituario includes a stdio MCP server with three read-only tools:

| Tool | Input | Use |
| --- | --- | --- |
| `scan_repo` | `target`: directory, `.zip` path or public GitHub URL | Full scan with findings, countdowns and plans |
| `check_eol` | `product`, `cycle`, e.g. `nodejs` and `18`, or `aws-lambda` and `nodejs20.x` | One lifecycle lookup with its plan |
| `check_text` | `text`, optional `path` such as `Dockerfile` | Check pasted file content |

To register it in Kiro:

1. Run `npm run build`.
2. Copy [`docs/kiro-mcp.json`](docs/kiro-mcp.json) to `.kiro/settings/mcp.json` in your workspace. This file is git-ignored, so each person keeps their own copy:

   ```json
   {
     "mcpServers": {
       "obituario": {
         "command": "node",
         "args": ["dist-cli/mcp/server.js"],
         "disabled": false,
         "autoApprove": ["check_eol", "check_text"]
       }
     }
   }
   ```

3. Kiro reconnects when the file is saved. If the server does not start, replace `dist-cli/mcp/server.js` with its absolute path.
4. Ask Kiro chat, for example: "Call Obituario's check_eol tool for nodejs, cycle 18."

`scan_repo` is left out of `autoApprove` because it reads the disk and the network; Kiro asks before each call.

## Kiro save hook

`.kiro/hooks/` holds two hooks that work as a pair whenever a declaration file is saved:

- `obituario-on-save.json` runs `obituario hook`, which scans only the saved file and writes the result to `.kiro/logs/obituario-notice.txt`.
- `obituario-on-save-notice.json` tells the agent to read that file and report anything dead or critical.

They are split because Kiro does not pass a save hook's command output to the agent. We tried exit 1 with stderr, exit 2 with stderr and exit 0 with stdout, and none of them reached the agent. An agent hook's prompt does. Every run is also logged to `.kiro/logs/obituario-hook.jsonl`. File hooks fire on files the agent saves.

## How we used Kiro

- **Specs.** [`.kiro/specs/obituario/requirements.md`](.kiro/specs/obituario/requirements.md), [`design.md`](.kiro/specs/obituario/design.md) and [`tasks.md`](.kiro/specs/obituario/tasks.md) were written before any code. The design fixed the shape of the core: pure scanners, an injected clock, injected HTTP and file access, and dates from endoflife.date only. The build then went in five phases, each closed only after its gate passed. `tasks.md` was audited against the actual files and test runs at every phase, and its checkmarks cite commits, CI runs and evidence files.
- **Steering.** [`.kiro/steering/obituario.md`](.kiro/steering/obituario.md) held the rules for every session: strict TypeScript, the clock interface, no invented dates, the status thresholds and the phase gates.
- **Hooks.** Created with Kiro's hook tool. Proving that a warning actually reaches the agent took three failed delivery attempts, recorded in the evidence, before we found the pairing above. On a save of `tests/fixtures/sample-repo/.nvmrc`, Kiro delivered the instruction and the agent reported "DEAD nodejs 18 … migrate to 26".
- **MCP.** The same core that drives the web app is exposed to Kiro as an MCP server. Called from Kiro chat, `check_eol` for Node.js 18 returned the status, dates, successor, source and EARS plan.

### Evidence

| What | Where |
| --- | --- |
| `check_eol` called from Kiro chat | [`docs/evidence/mcp-kiro-chat.md`](docs/evidence/mcp-kiro-chat.md) |
| Save hook warning delivered to the agent | [`docs/evidence/hook-notice-delivered.txt`](docs/evidence/hook-notice-delivered.txt), [`hook-runs.jsonl`](docs/evidence/hook-runs.jsonl) |
| MCP server over real stdio | [`docs/evidence/mcp-smoke.json`](docs/evidence/mcp-smoke.json) |
| Deployed site in a real browser | [`docs/evidence/browser-smoke.json`](docs/evidence/browser-smoke.json) |
| Accessibility (axe-core and keyboard) | [`docs/evidence/a11y.json`](docs/evidence/a11y.json) |
| Build log, defects found and fixed | [`docs/overnight-report.md`](docs/overnight-report.md), [`docs/BLOCKERS.md`](docs/BLOCKERS.md) |

## Accessibility

axe-core reports no WCAG 2.2 AA or best-practice violations on the main screen, the ZIP folder question, the scan results or the migration dialog, at 1280 and 320 px. The page works by keyboard alone: a skip link, visible focus on every control, focus moved to the results after a scan, and a modal migration dialog that keeps focus inside, closes with Escape and returns focus to its button. Status is always a word plus a symbol, never colour alone. A unit test checks every text colour pair against WCAG AA contrast. Run the checks with `node scripts/a11y-check.mjs <app-url>`.

## Known limitations

- **ZIPs with one top-level folder.** GitHub builds its archives with `git archive`, which stores the commit SHA as the ZIP comment, and wraps the files in one folder. A ZIP you make yourself with `git archive` carries the same comment, so the comment alone cannot identify a GitHub download. Obituario removes the folder without asking only when its name ends in that commit's SHA, as GitHub's API zipballs (`owner-repo-<sha7>/`) and commit downloads (`repo-<sha>/`) do. For any other hyphenated folder, such as a branch download (`repo-main/`) or your own `infra-prod/`, the web app asks whether it is GitHub's download folder or part of your repository. The CLI and the MCP `scan_repo` tool can't ask, so they keep the folder in the paths.
- **GitHub Actions pins** such as `actions/checkout@v3` are always reported as unknown, because endoflife.date does not track actions.
- **Public repositories only.** GitHub allows 60 anonymous API requests per hour per IP; a browser scan uses two or three. A repository too large for GitHub to list in one response is refused rather than scanned partially.
- **Runtime versions only.** Obituario checks runtimes, images, runners, Lambda runtimes and model IDs, not package dependency trees.

## Project layout

```
src/core/       scanners, lifecycle lookup, evaluator, migration plans (no I/O)
src/adapters/   file, ZIP, GitHub and HTTP access
src/app/        React web app
src/cli/        obituario scan and obituario hook
src/mcp/        stdio MCP server
tests/          unit, integration, contract and UI tests
scripts/        browser, accessibility and MCP smoke checks
.kiro/          specs, steering and hooks
docs/           evidence, report, MCP template, Devpost drafts
```

## License

MIT. See [LICENSE](LICENSE).
