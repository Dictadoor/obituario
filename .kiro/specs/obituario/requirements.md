# Obituario – Requirements

**Kiroween 2026 Costume Contest** · Candlelit broadsheet of premonitions for dependencies

---

## 1. Purpose

Obituario scans a software repository (GitHub URL, ZIP archive, or local directory) and
produces a candlelit broadsheet listing every dependency whose end-of-life date is known,
with a countdown, exact source location, and a migration plan written in EARS notation.

---

## 2. Functional Requirements

### 2.1 Inputs

| ID | Requirement |
|----|-------------|
| FR-01 | Accept a public GitHub repository URL (HTTPS `github.com/owner/repo`). |
| FR-02 | Accept a ZIP archive upload (browser) or local file-system path (CLI/MCP). |
| FR-03 | Accept a local directory path (CLI/MCP). |
| FR-04 | Respect user-supplied exclusion patterns (glob list). |

### 2.2 Artifact scanning

| ID | Requirement |
|----|-------------|
| FR-10 | Detect **Node.js** runtime version from `.nvmrc`, `.node-version`, `engines.node` in `package.json`. |
| FR-11 | Detect **npm / yarn / pnpm** lockfile format version and infer engine range. |
| FR-12 | Detect **Python** version from `.python-version`, `Pipfile`, `pyproject.toml` (`requires-python`), `runtime.txt`. |
| FR-13 | Detect **Go** version from `go.mod` (`go` directive). |
| FR-14 | Detect **Ruby** version from `.ruby-version`, `Gemfile` (`ruby` directive). |
| FR-15 | Detect **.NET** TFM / SDK version from `*.csproj`, `global.json`, `Directory.Build.props`. |
| FR-16 | Detect **Docker base images** from `FROM` lines in `Dockerfile*` and `docker-compose*.yml`. |
| FR-17 | Detect **GitHub Actions** runner labels (`runs-on`) and action `uses:` version pins. |
| FR-18 | Detect **AWS Lambda runtime** from SAM `template.yaml`, Serverless Framework `serverless.yml`, AWS CDK TypeScript source, Terraform `aws_lambda_function` resource. |
| FR-19 | Detect **provider-documented AI model IDs** (OpenAI, Anthropic, AWS Bedrock, Google Vertex, Azure OpenAI) from source files and config. |
| FR-20 | Each detected artifact records: ecosystem, product name, version/cycle, file path, line number, and raw matched text. |

### 2.3 Exclusions

| ID | Requirement |
|----|-------------|
| FR-30 | Skip directories: `node_modules`, `.git`, `dist`, `build`, `__pycache__`, `.venv`, `vendor`, `coverage`, `.nyc_output`. |
| FR-31 | Skip lockfiles: `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `poetry.lock`, `Pipfile.lock`, `Gemfile.lock`, `go.sum`. |
| FR-32 | Skip minified files: any filename matching `*.min.js`, `*.min.css`. |
| FR-33 | Skip binary files (detected by null-byte presence in first 8 KB). |
| FR-34 | Skip files over 1 MB. |

### 2.4 EOL evaluation

| ID | Requirement |
|----|-------------|
| FR-40 | Fetch EOL dates **only** from endoflife.date API and official provider calendars; never invent dates. |
| FR-41 | Status `dead` — EOL date is in the past. |
| FR-42 | Status `critical` — EOL date is within 90 days. |
| FR-43 | Status `endangered` — EOL date is within 365 days. |
| FR-44 | Status `alive` — EOL date is more than 365 days away. |
| FR-45 | Status `unknown` — no EOL data found for the product/cycle. |
| FR-46 | Merge detections of the same product + cycle; record all locations. |

### 2.5 Outputs

| ID | Requirement |
|----|-------------|
| FR-50 | Produce a **summary** object: total artifacts scanned, counts per status, scan timestamp UTC. |
| FR-51 | Produce per-finding: status, countdown (days), EOL date, all file:line locations, migration plan in EARS Markdown. |
| FR-52 | EARS migration plan format: `[WHEN <trigger>] the system SHALL <action>` or `[WHERE <condition>] the developer SHALL <action>`. |
| FR-53 | Provide a **hook context** string (compact JSON ≤ 512 chars) for IDE PostFileSave hooks. |

### 2.6 Clock and I/O injection

| ID | Requirement |
|----|-------------|
| FR-60 | All "today" references resolve through an injected `Clock` interface (`now(): Date`). |
| FR-61 | All file-system reads go through an injected `FileReader` interface. |
| FR-62 | All HTTP calls go through an injected `HttpClient` interface. |
| FR-63 | Default implementations use `Date`, Node `fs/promises`, and `fetch`. |

---

## 3. Non-Functional Requirements

| ID | Requirement |
|----|-------------|
| NFR-01 | Written in strict TypeScript (`strict: true`, no `any` escapes). |
| NFR-02 | React 18 / Vite 5 frontend; Vitest for all tests. |
| NFR-03 | Test suite must pass in CI without network access (all HTTP mocked). |
| NFR-04 | Core logic is framework-free (no React imports in `src/core/`). |
| NFR-05 | MIT licensed. |
| NFR-06 | Offline demo bundled: fixture scan result embedded as a JSON import. |
| NFR-07 | UI available in English and Spanish; language auto-detected from browser locale with manual toggle. |
| NFR-08 | WCAG 2.1 AA colour contrast on all UI states. |
| NFR-09 | Responsive: usable at 320 px width. |
| NFR-10 | CLI: `npx obituario scan <path|url>` exits 0 (alive/unknown), 1 (critical/dead present). |

---

## 4. Out of Scope (Phase A)

- Private GitHub repositories (OAuth).
- npm / PyPI package-level dependency trees (only runtime/language versions).
- Automatic PR creation.
- Persistent database storage.
