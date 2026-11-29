# Obituario – Tasks

Legend: `[x]` = present on disk and covered by a passing gate. `[ ]` = missing or not verified.
Phase A audit date: 2026-11-29. Evidence: `npm run verify` (167 tests, 81.33 % lines) and `npm run build`, both exit 0.

---

## Phase A: Core Scaffolding and Pure TypeScript Logic — VERIFIED

### A-1 Project Scaffolding
- [x] `package.json` (React 18, Vite 5, TypeScript, Vitest, fast-check, @types/node)
- [x] `tsconfig.json` (strict mode, no project reference)
- [x] `tsconfig.node.json` (typechecked explicitly by `npm run typecheck`)
- [x] `vite.config.ts`
- [x] `vitest.config.ts` with coverage thresholds (80 / 75 / 80 / 80)
- [x] `.gitignore`
- [x] `LICENSE` (MIT)
- [x] `index.html`

### A-2 Domain Models and Ports
- [x] `src/core/models.ts`
- [x] `src/core/ports.ts`

### A-3 Exclusions
- [x] `src/core/exclusions.ts`
- [x] Tests: `describe('shouldExclude')` in `tests/unit/core.test.ts` (consolidated; no separate `exclusions.test.ts`)

### A-4 Scanners
- [x] `nodeScanner`, `pythonScanner`, `goScanner`, `rubyScanner`, `dotnetScanner`, `dockerScanner`, `actionsScanner`, `lambdaScanner`, `aiModelScanner` in `src/core/scanners/`
- [x] `src/core/scanners/index.ts` (`runAllScanners`)
- [x] Per-scanner tests: one `describe` per scanner in `tests/unit/core.test.ts` (consolidated)
- [x] `tests/contracts/scanner.contract.ts` (20 tests; runs because its exact path is in the Vitest `include`)

### A-5 Merger
- [x] `src/core/merger.ts`
- [x] Tests: `describe('mergeArtifacts')` in `tests/unit/core.test.ts`, including a fast-check property

### A-6 EOL Evaluator
- [x] `src/core/evaluator.ts` (dead / critical / endangered / alive / unknown, `noEolPlanned`, `deadWithUnknownDate`)
- [x] Tests: `describe('evaluateEol')` and `describe('evaluateEol – deadWithUnknownDate')`, including a fast-check property

### A-7 EOL Fetcher and provider data
- [x] `src/core/eolFetcher.ts` (endoflife.date, per-product `sourceUrl`, `supportDate`)
- [x] `src/core/aiModelCalendar.ts` (OpenAI, Anthropic, Google; AWS Lambda uses the live dataset)
- [x] Tests: `describe('createEolFetcher')`, `describe('aiModelCalendar – lookupAiModel')`

### A-8 Migration Plan Generator
- [x] `src/core/migrationPlan.ts` (EARS)
- [x] Tests: `describe('generateMigrationPlan')`

### A-9 Hook Context
- [x] `src/core/hookContext.ts` and `src/core/hookContextReader.ts`
- [x] Tests: `describe('buildHookContext')`, `describe('readHookFilePath')`
- [ ] `hookContext.ts` trimming fallback branches (lines 52-54, 58-59) are not exercised

### A-10 Orchestrator
- [x] `src/core/orchestrator.ts` (`scanRepo`)
- [x] `tests/integration/orchestrator.test.ts` (18 tests, mocked HTTP)

### A-11 Adapters (I/O injection defaults)
- [x] `src/adapters/SystemClock.ts`, `FetchHttpClient.ts`, `NodeFileReader.ts` exist
- [ ] Adapter tests: none at the end of Phase A (0 % coverage). Added in Phase B.

### A-12 Fixtures
- [x] `tests/fixtures/sample-repo/` exists
- [ ] No test reads `sample-repo` at the end of Phase A; the suites use in-memory fixtures. Wired up in Phase B.
- [ ] `tests/fixtures/eol-responses/` was never created; HTTP stubs are inline in the tests

### A-13 Build / Verify scripts
- [x] `dev`, `build`, `preview`, `typecheck`, `test`, `test:watch`, `test:coverage`, `verify`

---

## Phase B: Public GitHub Integration — IN PROGRESS
- [ ] `src/core/githubUrl.ts` (strict URL parsing)
- [ ] `src/core/archiveLimits.ts` (limits and typed errors)
- [ ] `src/adapters/ZipFileReader.ts`
- [ ] `src/adapters/GitHubArchiveLoader.ts` (CORS-safe browser fetch, no credentials, rate-limit handling)
- [ ] Fixture-backed tests for the above, plus adapter and `sample-repo` tests
- [ ] CI workflow and GitHub Pages workflow
- [ ] Repository and Pages publication (only if `gh auth status` succeeds)

## Phase C: Candlelit UI
- [ ] React app shell with Vite
- [ ] English / Spanish i18n
- [ ] CandlelitBroadsheet layout
- [ ] FindingCard component
- [ ] MigrationDialog component
- [ ] API / ZIP / folder input controls
- [ ] Bundled offline demo (fixture JSON import)
- [ ] WCAG 2.1 AA colour contrast audit
- [ ] CLI (`obituario scan <path|url>`)

## Phase D: MCP Server and IDE Hook
- [ ] `src/mcp/server.ts` — stdio MCP server
- [ ] `scan_repo`, `check_eol`, `check_text` tools
- [ ] `.kiro/hooks/` PostFileSave hook
- [ ] IDE evidence screenshots

## Phase E: Accessibility, README, Deployment
- [ ] README.md with usage and evidence
- [ ] Deployment verification
- [ ] axe-core automated accessibility tests
- [ ] Judge materials
