# Obituario – Design

---

## 1. Architecture Overview

```
┌────────────────────────────────────────────────────────┐
│  Presentation Layer (Phase C)                          │
│  React 18 + Vite 5  ·  English / Spanish               │
│  CandlelitBroadsheet, FindingCard, MigrationDialog     │
└──────────────────────┬─────────────────────────────────┘
                       │ props / hooks
┌──────────────────────▼─────────────────────────────────┐
│  Application Layer                                     │
│  scanRepo()  ·  evaluateEol()  ·  buildSummary()       │
│  generateMigrationPlan()                               │
└──────────────────────┬─────────────────────────────────┘
                       │ interfaces
┌──────────────────────▼─────────────────────────────────┐
│  Core Domain  (src/core/)  — zero framework deps       │
│  models · scanners · evaluator · merger · reporter     │
└──────────────────────┬─────────────────────────────────┘
                       │ injected
┌──────────────────────▼─────────────────────────────────┐
│  I/O Adapters  (src/adapters/)                         │
│  NodeFileReader · FetchHttpClient · SystemClock        │
│  ZipFileReader · GitHubArchiveLoader                   │
└────────────────────────────────────────────────────────┘
```

---

## 2. Domain Models (`src/core/models.ts`)

```typescript
export type EolStatus = 'dead' | 'critical' | 'endangered' | 'alive' | 'unknown';
export type Ecosystem =
  | 'nodejs' | 'python' | 'go' | 'ruby' | 'dotnet'
  | 'docker' | 'github-actions' | 'aws-lambda' | 'ai-model';

export interface Location {
  file: string;   // relative path from repo root
  line: number;   // 1-based
  raw: string;    // matched text snippet
}

export interface Artifact {
  ecosystem: Ecosystem;
  product: string;    // e.g. "node", "python", "ubuntu"
  cycle: string;      // e.g. "20", "3.11", "20.04"
  locations: Location[];
}

export interface EolInfo {
  eolDate: string | null;   // ISO-8601 date or null
  lts?: boolean;
  latestRelease?: string;
}

export interface Finding {
  artifact: Artifact;
  eolInfo: EolInfo;
  status: EolStatus;
  daysUntilEol: number | null;
  migrationPlan: string;    // EARS Markdown
}

export interface ScanSummary {
  scannedAt: string;        // ISO-8601 UTC
  totalArtifacts: number;
  byStatus: Record<EolStatus, number>;
}

export interface ScanResult {
  summary: ScanSummary;
  findings: Finding[];
  hookContext: string;      // compact JSON ≤ 512 chars
}
```

---

## 3. I/O Interfaces (`src/core/ports.ts`)

```typescript
export interface Clock {
  now(): Date;
}

export interface FileEntry {
  path: string;        // relative
  size: number;        // bytes
  read(): Promise<Uint8Array>;
}

export interface FileReader {
  list(): Promise<FileEntry[]>;
}

export interface HttpClient {
  get(url: string): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
}
```

---

## 4. Scanner Contracts

Each scanner is a pure function:

```typescript
type Scanner = (files: FileEntry[], reader: FileReader) => Promise<Artifact[]>;
```

Scanners must not perform HTTP calls; they only parse file content.

Scanners for Phase A:

| Module | Detects |
|--------|---------|
| `nodeScanner` | `.nvmrc`, `.node-version`, `package.json#engines.node` |
| `pythonScanner` | `.python-version`, `Pipfile`, `pyproject.toml`, `runtime.txt` |
| `goScanner` | `go.mod` |
| `rubyScanner` | `.ruby-version`, `Gemfile` |
| `dotnetScanner` | `*.csproj`, `global.json`, `Directory.Build.props` |
| `dockerScanner` | `Dockerfile*`, `docker-compose*.yml` |
| `actionsScanner` | `.github/workflows/*.yml` |
| `lambdaScanner` | SAM `template.yaml`, Serverless `serverless.yml`, CDK TS, Terraform `.tf` |
| `aiModelScanner` | Source files and config for known model ID patterns |

---

## 5. EOL Evaluator (`src/core/evaluator.ts`)

```
given EolInfo and Clock.now():
  if eolDate is null → unknown
  if eolDate < today → dead   (days < 0)
  if days ≤ 90      → critical
  if days ≤ 365     → endangered
  else              → alive
```

Thresholds are named constants, not magic numbers.

---

## 6. Merger (`src/core/merger.ts`)

Groups `Artifact[]` by `(ecosystem, product, cycle)` key, concatenating `locations` arrays.
De-duplicates identical `(file, line)` pairs.

---

## 7. EOL Fetcher (`src/core/eolFetcher.ts`)

Calls `https://endoflife.date/api/{product}/{cycle}.json`.
Returns `EolInfo | null`. Caches responses per `(product, cycle)` within a single scan run.
Never injects dates from any other source.

---

## 8. Migration Plan Generator (`src/core/migrationPlan.ts`)

Produces EARS-formatted Markdown:

- Dead/Critical: `WHEN the current cycle is end-of-life, the developer SHALL upgrade to <latestRelease> before <eolDate>.`
- Endangered: `WHERE <product> <cycle> reaches end-of-life on <eolDate>, the developer SHALL plan migration within 365 days.`
- Alive: brief confirmation statement.
- Unknown: guidance to verify on endoflife.date.

---

## 9. Hook Context (`src/core/hookContext.ts`)

Serialises the top-3 `dead`/`critical` findings into a JSON string ≤ 512 chars:

```json
{"dead":1,"critical":2,"top":[{"p":"node","c":"16","f":"package.json:5"}]}
```

---

## 10. File Layout

```
obituario/
├── .kiro/
│   ├── specs/obituario/{requirements,design,tasks}.md
│   └── steering/obituario.md
├── src/
│   ├── core/
│   │   ├── models.ts
│   │   ├── ports.ts
│   │   ├── exclusions.ts
│   │   ├── merger.ts
│   │   ├── evaluator.ts
│   │   ├── eolFetcher.ts
│   │   ├── migrationPlan.ts
│   │   ├── hookContext.ts
│   │   ├── scanners/
│   │   │   ├── index.ts
│   │   │   ├── nodeScanner.ts
│   │   │   ├── pythonScanner.ts
│   │   │   ├── goScanner.ts
│   │   │   ├── rubyScanner.ts
│   │   │   ├── dotnetScanner.ts
│   │   │   ├── dockerScanner.ts
│   │   │   ├── actionsScanner.ts
│   │   │   ├── lambdaScanner.ts
│   │   │   └── aiModelScanner.ts
│   │   └── orchestrator.ts
│   ├── adapters/
│   │   ├── NodeFileReader.ts
│   │   ├── FetchHttpClient.ts
│   │   ├── SystemClock.ts
│   │   ├── ZipFileReader.ts
│   │   └── GitHubArchiveLoader.ts
│   └── app/
│       └── (Phase C: React components)
├── tests/
│   ├── fixtures/
│   │   ├── sample-repo/        (minimal fake repo tree)
│   │   └── eol-responses/      (canned endoflife.date JSON)
│   ├── contracts/
│   │   └── scanner.contract.ts
│   ├── unit/
│   │   ├── exclusions.test.ts
│   │   ├── merger.test.ts
│   │   ├── evaluator.test.ts
│   │   ├── migrationPlan.test.ts
│   │   ├── hookContext.test.ts
│   │   ├── scanners/
│   │   │   ├── nodeScanner.test.ts
│   │   │   ├── pythonScanner.test.ts
│   │   │   ├── goScanner.test.ts
│   │   │   ├── rubyScanner.test.ts
│   │   │   ├── dotnetScanner.test.ts
│   │   │   ├── dockerScanner.test.ts
│   │   │   ├── actionsScanner.test.ts
│   │   │   ├── lambdaScanner.test.ts
│   │   │   └── aiModelScanner.test.ts
│   │   └── eolFetcher.test.ts
│   └── integration/
│       └── orchestrator.test.ts
├── index.html
├── vite.config.ts
├── vitest.config.ts
├── tsconfig.json
├── tsconfig.node.json
├── package.json
├── .gitignore
└── LICENSE
```

---

## 11. Testing Strategy

- **Contract tests** (`tests/contracts/scanner.contract.ts`): every scanner must satisfy shape invariants (ecosystem set, non-empty product/cycle, locations with file+line).
- **Unit tests**: one file per module; fixture-driven; no network.
- **Integration test**: `orchestrator.test.ts` runs against `tests/fixtures/sample-repo/` with all HTTP mocked via `HttpClient` stub.
- **Property tests**: `evaluator` and `merger` use fast-check to verify invariants across random inputs.
- Coverage threshold: 80 % lines (enforced in `vitest.config.ts`).
