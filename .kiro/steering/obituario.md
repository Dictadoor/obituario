# Obituario – Steering Instructions

## Project identity
- **Name**: Obituario (singular)
- **Contest**: Kiroween 2026 Costume Contest
- **Concept**: A candlelit broadsheet of premonitions — scan a repo and surface every dependency whose end-of-life date is known, with a countdown, exact file:line, and an EARS-format migration plan.

## Cardinal rules
1. **Never copy** code, configs, tests, assets, Git history, or dependencies from the sibling `Obituarios` prototype workspace. All files must be authored fresh.
2. **Never edit** anything outside the `Obituario` workspace root.
3. **No destructive Git commands** (`reset --hard`, `push --force`, branch delete without prompt).
4. **No publishing** (npm publish, GitHub Pages deploy, Vercel deploy) without explicit user instruction.
5. All "today" references use the injected `Clock` interface — never `new Date()` directly in core logic.
6. All EOL dates come exclusively from `endoflife.date` API or official provider calendars. Never invent or estimate dates.
7. UI language: English primary, Spanish translations. No other languages.
8. TypeScript `strict: true` everywhere. No `any` escape hatches.

## Phase gates
- Phase A (scaffolding + core) → user review → Phase B (GitHub/ZIP adapters) → review → Phase C (UI) → review → Phase D (MCP + hook) → review → Phase E (docs + deploy).
- Do not start the next phase until the user explicitly approves the previous one.

## Code style
- Pure functions in `src/core/` — no side effects, no framework imports.
- Adapters in `src/adapters/` wire `core` to real I/O.
- Tests in `tests/` mirror the `src/` tree.
- 80 % line coverage minimum enforced by Vitest.
- EARS format for migration plans: `WHEN … SHALL …` or `WHERE … SHALL …`.

## Naming conventions
- Files: `camelCase.ts` for modules, `PascalCase.ts` for class-based adapters.
- Types: PascalCase interfaces and type aliases.
- Constants: SCREAMING_SNAKE_CASE for threshold values.

## EOL status thresholds
```
dead        — eolDate in the past
critical    — 0 < daysUntilEol ≤ 90
endangered  — 90 < daysUntilEol ≤ 365
alive       — daysUntilEol > 365
unknown     — no eolDate available
```

## Hook context spec
Compact JSON ≤ 512 chars. Top 3 dead/critical findings:
```json
{"dead":N,"critical":N,"top":[{"p":"product","c":"cycle","f":"file:line"}]}
```
